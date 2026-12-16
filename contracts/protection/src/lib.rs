#![no_std]

use soroban_sdk::{contract, contracterror, contractimpl, contracttype, token, Address, BytesN, Env};

#[contract]
pub struct Protection;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Status {
    Reserved,
    Accepted,
    Refunded,
    Cancelled,
}

#[contracttype]
#[derive(Clone)]
pub struct Order {
    pub buyer: Address,
    pub amount: i128,
    pub status: Status,
    pub evidence: Option<BytesN<32>>,
}

#[contracttype]
#[derive(Clone)]
struct Config {
    provider: Address,
    verifier: Address,
    asset: Address,
    price: i128,
}

#[contracttype]
enum Key {
    Config,
    Available,
    Order(BytesN<32>),
    Transfer(BytesN<32>, u32),
}

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Error {
    InvalidAmount = 1,
    InsufficientCollateral = 2,
    OrderExists = 3,
    UnknownOrder = 4,
    OrderClosed = 5,
    PaymentUsed = 6,
    Overflow = 7,
}

#[contractimpl]
impl Protection {
    pub fn __constructor(
        env: Env, provider: Address, verifier: Address, asset: Address, price: i128,
    ) -> Result<(), Error> {
        if price <= 0 {
            return Err(Error::InvalidAmount);
        }
        env.storage().instance().set(&Key::Config, &Config { provider, verifier, asset, price });
        env.storage().instance().set(&Key::Available, &0_i128);
        Ok(())
    }

    pub fn fund(env: Env, amount: i128) -> Result<(), Error> {
        let config = config(&env);
        config.provider.require_auth();
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let balance = available(&env).checked_add(amount).ok_or(Error::Overflow)?;
        token::Client::new(&env, &config.asset).transfer(
            &config.provider, &env.current_contract_address(), &amount,
        );
        set_available(&env, balance);
        Ok(())
    }

    pub fn withdraw(env: Env, amount: i128) -> Result<(), Error> {
        let config = config(&env);
        config.provider.require_auth();
        take_available(&env, amount)?;
        token::Client::new(&env, &config.asset).transfer(
            &env.current_contract_address(), &config.provider, &amount,
        );
        Ok(())
    }

    pub fn reserve(env: Env, id: BytesN<32>, buyer: Address) -> Result<(), Error> {
        let config = config(&env);
        config.verifier.require_auth();
        let key = Key::Order(id);
        if env.storage().persistent().has(&key) {
            return Err(Error::OrderExists);
        }
        take_available(&env, config.price)?;
        store(&env, &key, &Order {
            buyer, amount: config.price, status: Status::Reserved, evidence: None,
        });
        Ok(())
    }

    pub fn resolve(
        env: Env, id: BytesN<32>, tx_hash: BytesN<32>, event_index: u32,
        evidence: BytesN<32>, violated: bool,
    ) -> Result<(), Error> {
        let config = config(&env);
        config.verifier.require_auth();
        let key = Key::Order(id);
        let mut order = reserved_order(&env, &key)?;
        let transfer_key = Key::Transfer(tx_hash, event_index);
        if env.storage().persistent().has(&transfer_key) {
            return Err(Error::PaymentUsed);
        }
        store(&env, &transfer_key, &true);
        order.evidence = Some(evidence);
        if violated {
            order.status = Status::Refunded;
            store(&env, &key, &order);
            token::Client::new(&env, &config.asset).transfer(
                &env.current_contract_address(), &order.buyer, &order.amount,
            );
        } else {
            order.status = Status::Accepted;
            store(&env, &key, &order);
            release(&env, order.amount)?;
        }
        Ok(())
    }

    pub fn cancel_unpaid(env: Env, id: BytesN<32>) -> Result<(), Error> {
        config(&env).verifier.require_auth();
        let key = Key::Order(id);
        let mut order = reserved_order(&env, &key)?;
        order.status = Status::Cancelled;
        store(&env, &key, &order);
        release(&env, order.amount)
    }

    pub fn available(env: Env) -> i128 {
        available(&env)
    }

    pub fn order(env: Env, id: BytesN<32>) -> Option<Order> {
        env.storage().persistent().get(&Key::Order(id))
    }
}

fn config(env: &Env) -> Config {
    env.storage().instance().get(&Key::Config).unwrap()
}

fn reserved_order(env: &Env, key: &Key) -> Result<Order, Error> {
    let order: Order = env.storage().persistent().get(key).ok_or(Error::UnknownOrder)?;
    if order.status != Status::Reserved {
        return Err(Error::OrderClosed);
    }
    Ok(order)
}

fn available(env: &Env) -> i128 {
    env.storage().instance().get(&Key::Available).unwrap_or(0)
}

fn set_available(env: &Env, amount: i128) {
    env.storage().instance().set(&Key::Available, &amount);
    let ttl = env.storage().max_ttl().min(120_960);
    env.storage().instance().extend_ttl(ttl / 2, ttl);
}

fn store<T>(env: &Env, key: &Key, value: &T)
where
    T: soroban_sdk::IntoVal<Env, soroban_sdk::Val>,
{
    env.storage().persistent().set(key, value);
    let ttl = env.storage().max_ttl().min(120_960);
    env.storage().persistent().extend_ttl(key, ttl / 2, ttl);
}

fn take_available(env: &Env, amount: i128) -> Result<(), Error> {
    if amount <= 0 {
        return Err(Error::InvalidAmount);
    }
    let balance = available(env);
    if amount > balance {
        return Err(Error::InsufficientCollateral);
    }
    set_available(env, balance - amount);
    Ok(())
}

fn release(env: &Env, amount: i128) -> Result<(), Error> {
    set_available(env, available(env).checked_add(amount).ok_or(Error::Overflow)?);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::testutils::Address as _;

    #[test]
    fn verifier_authorization_is_required_to_reserve() {
        let env = Env::default();
        env.mock_all_auths();
        let provider = Address::generate(&env);
        let verifier = Address::generate(&env);
        let buyer = Address::generate(&env);
        let asset = env.register_stellar_asset_contract_v2(provider.clone()).address();
        let contract = env.register(Protection, (&provider, &verifier, &asset, 10_i128));
        let id = BytesN::from_array(&env, &[1; 32]);
        let client = ProtectionClient::new(&env, &contract);
        token::StellarAssetClient::new(&env, &asset).mint(&provider, &10);
        client.fund(&10);
        env.set_auths(&[]);
        assert!(client.try_reserve(&id, &buyer).is_err());
        assert!(client.order(&id).is_none());
        assert_eq!(client.available(), 10);
    }

    #[test]
    fn protects_reservations_and_refunds_once() {
        let env = Env::default();
        env.mock_all_auths();
        let provider = Address::generate(&env);
        let verifier = Address::generate(&env);
        let buyer = Address::generate(&env);
        let asset = env.register_stellar_asset_contract_v2(provider.clone()).address();
        token::StellarAssetClient::new(&env, &asset).mint(&provider, &30);
        let contract = env.register(Protection, (&provider, &verifier, &asset, 10_i128));
        let client = ProtectionClient::new(&env, &contract);
        client.fund(&30);
        let first = BytesN::from_array(&env, &[1; 32]);
        let second = BytesN::from_array(&env, &[2; 32]);
        let hash = BytesN::from_array(&env, &[3; 32]);
        let digest = BytesN::from_array(&env, &[4; 32]);
        client.reserve(&first, &buyer);
        client.reserve(&second, &buyer);
        assert_eq!(client.try_withdraw(&11), Err(Ok(Error::InsufficientCollateral)));
        client.resolve(&first, &hash, &0, &digest, &true);
        assert_eq!(client.order(&first).unwrap().status, Status::Refunded);
        assert_eq!(token::Client::new(&env, &asset).balance(&buyer), 10);
        assert_eq!(client.try_resolve(&first, &hash, &0, &digest, &true), Err(Ok(Error::OrderClosed)));
        assert_eq!(client.try_resolve(&second, &hash, &0, &digest, &true), Err(Ok(Error::PaymentUsed)));
        client.resolve(&second, &hash, &1, &digest, &false);
        assert_eq!(client.available(), 20);
    }
}
