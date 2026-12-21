/** @fileoverview Arena simulada com o gerenciador real de pedidos, relógio e servidor locais. */
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const root = path.resolve(__dirname, "../dist/extension");
const base = {
  energy: 51,
  energyMax: 100,
  energyCost: 20,
  secondsToNext: 122,
  wins: 5,
  losses: 0,
  regenSeconds: 250
};
const opp = { userId: "12345678-1234-1234-1234-123456789abc", winGain: 70, loseLoss: 78, level: 400 };
const tick = () => new Promise(setImmediate);
/** @param {object} [opts] Alterações simuladas de energia, trava ou resposta. @returns {object} Estado observável. */
function fixture(opts = {}) {
  let handler,
    sequence = 0;
  const calls = [],
    timers = new Map();
  const arena = { state: { ...base, ...opts.state }, opponents: opts.opponents ?? [opp], history: [] };
  const ctx = vm.createContext({
    console,
    chrome: {
      runtime: {
        id: "id",
        onMessage: {
          addListener: (fn) => {
            handler = fn;
          }
        }
      }
    },
    navigator: { locks: { request: async (_, _flags, fn) => fn(opts.lock === false ? null : {}) } },
    location: { origin: "https://riftstream.com.br" },
    setTimeout(fn, ms) {
      timers.set(fn, ms);
      return fn;
    },
    clearTimeout(fn) {
      timers.delete(fn);
    },
    postMessage(msg) {
      calls.push(msg);
      let body = arena;
      if (msg.type === "RIFTSTREAM_DUEL_PREVIEW") body = opts.preview;
      if (msg.type === "RIFTSTREAM_DUEL_FIGHT") {
        arena.state = { ...arena.state, energy: arena.state.energy - 20, secondsToNext: 48, losses: 1 };
        body = { state: arena.state, id: "fight" };
        if (opts.results?.length) {
          const won = opts.results.shift();
          body = { state: arena.state, id: "fight" + sequence, won };
          arena.history.unshift({
            id: body.id,
            won,
            mine: true,
            oppName: "Lua",
            at: new Date().toISOString()
          });
        }
      }
      const failed = opts.error && msg.type === "RIFTSTREAM_DUEL_FIGHT";
      setImmediate(() =>
        ctx.RiftStreamContentState.resolvePendingMessage({
          ...msg,
          type: msg.type + "_RESULT",
          body,
          ok: !failed,
          status: failed ? 400 : 200,
          seq: ++sequence,
          revision: 0
        })
      );
    }
  });
  ctx.window = ctx;
  ctx.RiftStreamStorage = opts.storage;
  Object.assign(ctx, {
    RiftControl: {
      authorize: async () => true,
      ledger: async () => ({ ok: true }),
      result() {},
      publish() {},
      observe() {}
    }
  });
  for (const file of [
    "constants",
    "helpers-core",
    "automation",
    "planner",
    "character-session",
    "inventory-tracker",
    "request-manager",
    "content-state",
    "duel-policy",
    "duels"
  ])
    vm.runInContext(fs.readFileSync(path.join(root, file + ".js"), "utf8"), ctx);
  ctx.RiftStreamContentState.state.masterEnabled = true;
  if (opts.options) ctx.RiftStreamContentState.state.options = opts.options;
  const send = (action, extra = {}) =>
    new Promise((resolve) => {
      handler(
        { action, channel: "duels", classes: [], order: "level", reserve: 0, ...extra },
        { id: "id" },
        resolve
      );
    });
  const settle = async () => {
    for (let i = 0; i < 8; i++) await tick();
    return send("status");
  };
  return { policy: ctx.RiftDuelPolicy, d: ctx.RiftDuels, send, calls, timers, settle, arena };
}
test("recarga inclui o primeiro ponto parcial, sem exceder capacidade", () => {
  const { d } = fixture();
  assert.equal(d.wait(base, 20), 0);
  assert.equal(d.wait({ ...base, energy: 31, secondsToNext: 48 }, 51), 4798);
  assert.throws(() => d.wait(base, 101));
  assert.throws(() => d.wait({ ...base, regenSeconds: 0 }, 60));
});
test("escolha de oponente e histórico usam o resultado do jogador inclusive em defesa", () => {
  const { d } = fixture();
  const other = { ...opp, level: 600, loseLoss: 10 };
  assert.equal(d.choose([other, opp], "level"), opp);
  assert.equal(d.choose([other, opp], "loseLoss"), other);
  const row = { id: "a", at: "2026-12-18T18:25:19.268183Z", mine: false, won: false, oppId: "privado" };
  const result = d.history([row, row]);
  assert.equal(result.length, 1);
  assert.equal(result[0].won, false);
  assert.equal(result[0].mine, false);
  assert.ok(!("oppId" in result[0]));
});
test("a sessão confere a reserva antes de lutar e cancela o agendamento ao parar", async () => {
  const { send, timers, settle, calls } = fixture();
  await send("refresh");
  await send("start", { reserve: 32 });
  assert.ok((await settle()).active);
  assert.deepEqual([...timers.values()], [123000]);
  assert.ok(calls.every((x) => x.type === "RIFTSTREAM_DUELS"));
  await send("stop");
  assert.equal(timers.size, 0);
});
test("uma derrota mantém a sessão, atualiza a tela e espera a recuperação integral", async () => {
  const { send, timers, settle, calls, d } = fixture();
  await send("refresh");
  await send("start");
  const view = await settle();
  assert.ok(view.active);
  assert.equal(view.snapshot.state.losses, 1);
  assert.equal(calls.filter((m) => m.type === "RIFTSTREAM_DUEL_FIGHT").length, 1);
  assert.equal(calls[2].payload.opponentId, opp.userId);
  assert.deepEqual([...timers.values()], [4799000]);
  d.reset();
  assert.equal(timers.size, 0);
  assert.equal((await send("status")).snapshot, null);
});
test("sem adversário ou trava não inicia lutas, sem compra de novas listas", async () => {
  for (const config of [{ opponents: [] }, { lock: false }]) {
    const { send, settle, calls } = fixture(config);
    await send("refresh");
    await send("start");
    assert.equal((await settle()).active, false);
    assert.ok(calls.every((m) => m.type === "RIFTSTREAM_DUELS"));
  }
});
test("o encerramento por erro HTTP nunca repete o POST", async () => {
  const { send, settle, calls, timers } = fixture({ error: true });
  await send("refresh");
  await send("start");
  const view = await settle();
  assert.equal(view.active, false);
  assert.match(view.status, /incerto/);
  assert.equal(calls.filter((m) => m.type === "RIFTSTREAM_DUEL_FIGHT").length, 1);
  assert.equal(timers.size, 0);
});
test("prioriza todas as classes marcadas antes de comparar nível ou honra", () => {
  const { d } = fixture();
  const a = { ...opp, cls: "archer", level: 10, loseLoss: 2 },
    b = { ...opp, cls: "warrior", level: 20, loseLoss: 9 },
    c = { ...opp, cls: "cleric", level: 30, loseLoss: 5 };
  const rows = [a, b, c];
  assert.equal(d.choose(rows, "level", ["warrior", "cleric"]), b);
  assert.equal(d.choose(rows, "loseLoss", ["warrior", "cleric"]), c);
  assert.equal(d.choose([a, b], "level", ["cleric"]), a);
  assert.equal(d.choose(rows, "level", []), a);
});
test("reavalia a preferência a cada recarga, supera 100 duelos e para sob comando", async () => {
  const alternative = { ...opp, cls: "archer", level: 1 };
  const preferred = { ...opp, cls: "cleric", userId: "12345678-1234-1234-1234-123456789def" };
  const { send, settle, calls, timers, arena } = fixture({ opponents: [alternative, preferred] });
  await send("refresh");
  await send("start", { classes: ["cleric"] });
  await settle();
  assert.equal((await send("active")).active, true);
  for (let i = 1; i <= 100; i++) {
    arena.state = { ...base };
    arena.opponents = i % 2 ? [alternative] : [alternative, preferred];
    const first = timers.keys().next().value;
    timers.delete(first);
    first();
    assert.ok((await settle()).active);
  }
  const fights = calls.filter((m) => m.type === "RIFTSTREAM_DUEL_FIGHT");
  assert.equal(fights.length, 101);
  fights.forEach((m, i) => assert.equal(m.payload.opponentId, i % 2 ? alternative.userId : preferred.userId));
  await send("stop");
  assert.equal((await send("active")).active, false);
  assert.equal(timers.size, 0);
});

const lua = { ...opp, name: "Lua", cls: "archer", level: 25, power: 300 };
const sol = {
  ...opp,
  name: "Sol",
  cls: "cleric",
  level: 30,
  power: 90,
  userId: "12345678-1234-1234-1234-123456789def"
};
test("exclusões precedem a preferência de classe e nunca são desfeitas pelo fallback", async () => {
  for (const excluded of [[" lUa "], ["Lua", "Sol"]]) {
    const { send, settle, calls } = fixture({ opponents: [lua, sol] });
    await send("refresh");
    await send("start", { classes: ["archer"], excluded, order: "adaptive" });
    const result = await settle();
    const posts = calls.filter((x) => x.type === "RIFTSTREAM_DUEL_FIGHT");
    assert.deepEqual(
      posts.map((p) => p.payload.opponentId),
      excluded.length === 1 ? [sol.userId] : []
    );
    assert.equal(result.active, excluded.length === 1);
  }
});
test("adaptativa considera poder e usa os mesmos critérios na previsão e no combate", async () => {
  const { send, settle, calls, policy } = fixture({
    opponents: [lua, sol],
    state: { power: 100, level: 25 }
  });
  const { snapshot } = await send("refresh");
  const prediction = policy.choose(snapshot.opponents, { order: "adaptive" });
  assert.equal(prediction.name, "Sol");
  assert.equal(prediction.analysis.power, -10);
  assert.equal(snapshot.opponents[0].analysis.risk, "Alto");
  assert.ok(!JSON.stringify(snapshot).includes(lua.userId));
  await send("start", { order: "adaptive" });
  await settle();
  assert.equal(calls[2].payload.opponentId, sol.userId);
});
test("estatísticas unificam IDs de luta, mantêm defesas e distinguem classes ausentes", () => {
  const { policy, d } = fixture();
  const row = { at: "2026-12-19T12:00:00Z", oppName: "Lua", won: true, id: "one", oppCls: "archer" };
  const list = d.history([
    row,
    row,
    { ...row, oppName: "lua", id: "two", won: false, mine: true, oppCls: null }
  ]);
  assert.equal(policy.totals(list, "cls").length, 2);
  const [group] = policy.totals(list, "name");
  assert.equal(group.wins, 1);
  assert.equal(group.losses, 1);
  const recent = policy.assess(lua, {}, list);
  assert.equal(recent.count, 1);
  assert.equal(recent.wins, 0);
  assert.equal(recent.power, null);
  assert.equal(policy.assess(lua).risk, "Sem dados");
  assert.equal(policy.assess(lua, {}, Array(8).fill(list[1])).count, 5);
});
test("vitória zera a sequência e duas derrotas seguidas pausam sem novo envio", async () => {
  const { send, settle, arena, timers, calls, d } = fixture({
    opponents: [lua],
    results: [false, true, false, false]
  });
  await send("refresh");
  await send("start", { lossLimit: 2 });
  for (const expected of [1, 0, 1]) {
    const result = await settle();
    assert.equal(result.streak, expected);
    assert.equal(result.active, true);
    arena.state = { ...base };
    const next = timers.keys().next().value;
    timers.delete(next);
    next();
  }
  const last = await settle();
  assert.equal(last.active, false);
  assert.equal(timers.size, 0);
  assert.match((await send("refresh")).status, /Pausa após 2/);
  assert.equal(last.snapshot.history.length, 4);
  assert.ok(last.snapshot.history.every((h) => h.cls === "archer"));
  assert.equal(calls.filter((m) => m.type === "RIFTSTREAM_DUEL_FIGHT").length, 4);
  d.reset();
  arena.history = [];
  assert.equal((await send("refresh")).snapshot.history.length, 0);
});
test("configuração inválida nunca autoriza duelo", async () => {
  const { send, calls } = fixture();
  await send("refresh");
  for (const opt of [
    { lossLimit: -1 },
    { lossLimit: 0.1 },
    { lossLimit: null },
    { excluded: [""] },
    { excluded: "Lua" }
  ])
    assert.ok((await send("start", opt)).error);
  assert.equal(calls.length, 1);
});

test("duelos persistem após recarga e respeitam a reposição de energia", async () => {
  const data = { riftAutoDuels: true };
  const storage = {
    get: async (defaults) => ({ ...defaults, ...data }),
    set: async (patch) => Object.assign(data, patch)
  };
  const a = fixture({ storage });
  await a.d.sync();
  await a.settle();
  assert.equal(data.riftDuelPending, false);
  assert.ok(data.riftDuelNext > Date.now());
  a.d.reset();
  const b = fixture({ storage });
  await b.d.sync();
  assert.equal((await b.settle()).active, true);
  assert.equal(b.calls.length, 0);
});
test("duelos não repetem uma luta pendente ou incerta", async () => {
  for (const pending of [false, true]) {
    const data = { riftAutoDuels: true, riftDuelPending: pending };
    const storage = {
      get: async (defaults) => ({ ...defaults, ...data }),
      set: async (patch) => Object.assign(data, patch)
    };
    const a = fixture({ storage, error: true });
    await a.d.sync();
    await a.settle();
    await a.d.sync();
    assert.equal(data.riftAutoDuels, false);
    assert.equal(a.calls.filter((m) => m.type === "RIFTSTREAM_DUEL_FIGHT").length, pending ? 0 : 1);
  }
});
test("prévia confirma o adversário e impede queda de patente ou aposta incerta", async () => {
  for (const lossHonor of [80, 100, null]) {
    const { send, calls, settle } = fixture({
      state: { honor: 990 },
      options: { duelRank: true, duelInspect: true },
      preview: { me: { honor: 990 }, opp, winHonor: 70, lossHonor }
    });
    await send("refresh");
    await send("start");
    await settle();
    assert.equal(calls.filter((x) => x.type === "RIFTSTREAM_DUEL_PREVIEW").length, 1);
    assert.equal(calls.filter((x) => x.type === "RIFTSTREAM_DUEL_FIGHT").length, lossHonor === 80 ? 1 : 0);
  }
});
test("missão de honra e derrota recente respeitam a lista de exclusões", () => {
  const { policy: p } = fixture();
  assert.equal(p.rank(900).name, "Ouro");
  assert.equal(p.rank(2500).next, null);
  const mission = p.objective([{ title: "Vença um duelo com mais honra" }]);
  const high = { ...opp, honor: 1000, name: "Lua", level: 500 },
    low = { ...opp, honor: 400, name: "Sol" };
  const config = { honor: 950, order: "level", mission, options: { duelMissions: true, duelAvoid: true } };
  assert.equal(p.choose([low, high], config), high);
  high.analysis = p.assess(high, {}, [{ mine: true, won: false, name: "Lua", at: Date.now() }]);
  assert.equal(p.choose([low, high], config), low);
  assert.equal(p.choose([low, high], { ...config, excluded: ["Sol"] }), undefined);
});
