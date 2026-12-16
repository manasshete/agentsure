const money = (units) => (units / 10_000_000).toFixed(2);
const notice = document.querySelector("#notice");
const orders = document.querySelector("#orders");
const controls = document.querySelectorAll("[data-scenario], #reset");
let busy = false;

async function request(path, body) {
  const response = await fetch(path, body === undefined ? {} : {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? "The request failed.");
  return data;
}

function render(state) {
  document.querySelector("#buyer").textContent = money(state.buyerBalance);
  document.querySelector("#collateral").textContent = money(state.collateral);
  document.querySelector("#refunded").textContent = money(state.refunds * state.price);
  document.querySelector("#empty").hidden = state.orders.length > 0;
  orders.replaceChildren(...state.orders.map((order) => {
    const row = document.createElement("li");
    const detail = document.createElement("div");
    const title = document.createElement("strong");
    const age = document.createElement("small");
    title.textContent = order.scenario === "fresh" ? "Fresh BTC quote" : "Stale BTC quote";
    age.textContent = `${order.age}s old · ${new Date(order.created_at).toLocaleTimeString()}`;
    detail.append(title, age);
    const actions = document.createElement("div");
    actions.className = "actions";
    const result = document.createElement("strong");
    result.className = order.refunded ? "refund" : "paid";
    result.textContent = order.refunded ? "+0.50 refunded" : "−0.50 paid";
    actions.append(result);
    if (order.refunded) {
      const replay = document.createElement("button");
      replay.className = "quiet";
      replay.textContent = "Retry claim";
      replay.addEventListener("click", () => run(async () => {
        await request(`/api/orders/${order.id}/replay`, {});
      }));
      actions.append(replay);
    }
    row.append(detail, actions);
    return row;
  }));
}

async function run(action) {
  if (busy) return;
  busy = true;
  controls.forEach((button) => { button.disabled = true; });
  try {
    await action();
  } catch (error) {
    notice.textContent = error.message;
  } finally {
    busy = false;
    controls.forEach((button) => { button.disabled = false; });
  }
}

document.querySelectorAll("[data-scenario]").forEach((button) => {
  button.addEventListener("click", () => run(async () => {
    const state = await request("/api/orders", { scenario: button.dataset.scenario });
    render(state);
    notice.textContent = state.orders[0].refunded
      ? "Guarantee violated. The simulation returned 0.50 USDC."
      : "Quote passed the freshness check.";
  }));
});
document.querySelector("#reset").addEventListener("click", () => run(async () => {
  render(await request("/api/reset", {}));
  notice.textContent = "Demo reset. Select a quote to begin.";
}));
run(async () => render(await request("/api/state")));
