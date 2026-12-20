/** @fileoverview Integra os scripts distribuídos em ambientes separados, sem conexão ao jogo. */
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { IDBFactory, IDBKeyRange } = require("fake-indexeddb");
const root = path.resolve(__dirname, "../dist/extension");
const manifest = require("../dist/extension/manifest.json");
const origin = "https://riftstream.com.br";
const url = "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api/me/character";
const tick = () => new Promise(setImmediate);

/** @param {object} env APIs disponíveis neste contexto. @param {string[]} files Arquivos distribuídos em ordem de carga.
 * @returns {object} Ambiente isolado. */
function load(env, files) {
  const ctx = vm.createContext({
    console: { log() {}, error() {}, warn: console.warn },
    URL,
    crypto,
    setTimeout,
    clearTimeout,
    structuredClone,
    ...env
  });
  for (const filename of files)
    vm.runInContext(fs.readFileSync(path.join(root, filename), "utf8"), ctx, { filename });
  return ctx;
}

/** @returns {object} Barramento com um receptor e respostas síncronas ou assíncronas. */
function channel() {
  let receive;
  return {
    onMessage: {
      addListener(fn) {
        receive = fn;
      }
    },
    send(message, sender) {
      return new Promise((resolve) => {
        const pending = receive(structuredClone(message), structuredClone(sender), (value) =>
          resolve(structuredClone(value))
        );
        if (pending !== true) resolve(undefined);
      });
    }
  };
}

/** @param {string} platform API que o painel deve usar. @returns {Promise<object>} Uma instalação, dois painéis e uma aba com dois mundos. */
async function fixture(platform = "browser") {
  const db = { masterEnabled: true, debug: false, riftPrefRevision: 0 },
    changes = [],
    traffic = [],
    frames = [],
    pending = [];
  const background = channel(),
    content = channel();
  const indexedDB = new IDBFactory();
  const runtime = { id: "rift", getURL: (file) => "chrome-extension://rift/" + file };
  const settings = { id: runtime.id, url: runtime.getURL("settings.html") + "#debug" };
  const sender = { id: runtime.id, url: origin + "/", frameId: 0, tab: { id: 8 } };
  let failWrite = false,
    loseReceipt = false,
    requests = 0;
  const storage = {
    onChanged: {
      addListener(fn) {
        changes.push(fn);
      }
    },
    local: {
      async get(defaults) {
        const result = { ...defaults };
        for (const k of Object.keys(defaults)) if (Object.hasOwn(db, k)) result[k] = db[k];
        return structuredClone(result);
      },
      async set(patch) {
        if (failWrite) {
          failWrite = false;
          throw Error("quota");
        }
        const diff = {};
        for (const [key, value] of Object.entries(patch)) {
          diff[key] = { oldValue: db[key], newValue: value };
          db[key] = structuredClone(value);
        }
        for (const fn of changes) fn(structuredClone(diff), "local");
      }
    }
  };
  load(
    {
      indexedDB,
      IDBKeyRange,
      browser: {
        storage,
        runtime: { ...runtime, onMessage: background.onMessage },
        alarms: { onAlarm: { addListener() {} }, get: async () => ({}) }
      }
    },
    ["routes.js", "history.js", "background.js"]
  );
  const panel = () => {
    const api = {
      storage,
      runtime: { ...runtime, sendMessage: (msg) => background.send(msg, settings) },
      tabs: {
        sendMessage: (id, msg) => {
          assert.equal(id, 8);
          return content.send(msg, settings);
        }
      }
    };
    if (platform === "chrome")
      api.storage = {
        ...storage,
        local: {
          get: (defaults, cb) => {
            void storage.local.get(defaults).then(cb);
          }
        }
      };
    return load({ window: {}, [platform]: api, indexedDB, IDBKeyRange }, [
      "routes.js",
      "history.js",
      "storage.js",
      "game-connection.js"
    ]);
  };
  const first = panel(),
    second = panel();
  /** @returns {object} Janela local com troca de cópias entre os dois contextos. */
  function world() {
    const w = {
      location: { origin, href: origin + "/" },
      addEventListener(type, fn) {
        if (type === "message") frames.push({ w, fn });
      },
      postMessage(msg, target) {
        assert.equal(target, origin);
        const copy = structuredClone(msg);
        traffic.push(copy);
        queueMicrotask(() => {
          for (const frame of frames) frame.fn({ source: frame.w, origin, data: structuredClone(copy) });
        });
      }
    };
    return w;
  }
  const main = world(),
    isolated = world();
  class XHR {
    open() {}
    send() {}
    setRequestHeader() {}
  }
  main.fetch = async () => {
    requests++;
    return new Response("{}", { status: 401 });
  };
  load(
    { window: main, document: {}, XMLHttpRequest: XHR },
    manifest.content_scripts.find((c) => c.world === "MAIN").js
  );
  const receipts = [],
    retry = Promise.withResolvers();
  const api = {
    storage,
    runtime: {
      ...runtime,
      onMessage: content.onMessage,
      async sendMessage(msg) {
        const task = background.send(msg, sender);
        pending.push(task);
        const answer = await task;
        if (msg.channel === "rift-history") {
          receipts.push({ key: msg.key, answer });
          if (receipts.length === 2) retry.resolve();
          if (loseReceipt) {
            loseReceipt = false;
            throw Error("resposta perdida");
          }
        }
        return answer;
      }
    }
  };
  isolated.RiftStreamContentPolling = { applyBackgroundPollingState() {} };
  const files = manifest.content_scripts.find((c) => c.js.includes("content.js")).js;
  const selected = files.filter(
    (file) =>
      files.indexOf(file) <= files.indexOf("debug-log.js") ||
      ["workshop.js", "storage.js", "content-storage.js", "content.js"].includes(file)
  );
  load({ window: isolated, browser: api, document: {} }, selected);
  await tick();
  const read = async () => {
    await tick();
    await Promise.all(pending);
    return first.RiftHistory.transact("read");
  };
  return {
    db,
    traffic,
    main,
    retried: retry.promise,
    receipts,
    read,
    game: isolated.RiftStreamContentState.state,
    logs: isolated.RiftDebugLog,
    connection: first.RiftGameConnection,
    a: first.window.RiftStreamStorage,
    b: second.window.RiftStreamStorage,
    fail() {
      failWrite = true;
    },
    lose() {
      loseReceipt = true;
    },
    calls: () => requests,
    fromGame: (patch) =>
      background.send({ channel: "rift-preferences", patch, revision: db.riftPrefRevision }, sender)
  };
}

for (const platform of ["browser", "chrome"]) {
  test(platform + " · painéis concorrentes preservam edições independentes e sincronizam a aba", async () => {
    const { a, b, db, game } = await fixture(platform);
    const defaults = { weapon: false, helmet: false };
    await Promise.all([
      a.edit("fuseSlotsEnabled", "weapon", true, false, defaults, ""),
      b.edit("fuseSlotsEnabled", "helmet", true, false, defaults, "")
    ]);
    assert.deepEqual(db.fuseSlotsEnabled, { weapon: true, helmet: true });
    assert.equal(game.fuseSlotsEnabled.weapon, true);
    assert.equal(game.fuseSlotsEnabled.helmet, true);
    assert.equal(game.prefRevision, 2);
    await assert.rejects(a.commit({ debug: true }, 0), { conflict: true });
    assert.equal(db.debug, false);
  });
}
test("falha de gravação chega ao painel e a próxima edição continua funcional", async () => {
  const { a, game, fail, db } = await fixture(),
    states = [];
  a.onSave((s) => states.push(s));
  fail();
  await assert.rejects(a.commit({ debug: true }, 0), /gravação/);
  assert.equal(game.debug, false);
  assert.equal(db.riftPrefRevision, 0);
  await a.commit({ debug: true }, 0);
  assert.deepEqual(states, ["saving", "failed", "saving", "saved"]);
  assert.equal(game.debug, true);
});

test("aba do jogo não pode gravar preferências privadas do painel", async () => {
  const { fromGame, db } = await fixture();
  for (const patch of [
    { debug: true },
    { riftProfiles: {}, riftSessionAction: "stop" },
    { riftProfiles: {}, masterEnabled: false }
  ]) {
    assert.equal(await fromGame(patch), undefined);
  }
  assert.equal(db.riftPrefRevision, 0);
  assert.equal(db.masterEnabled, true);
});

test("desligamento confirmado pelo background altera a resposta ao painel", async () => {
  const { a, connection } = await fixture();
  await connection.connect({ id: 8 }, false);
  await a.commit({ masterEnabled: false }, 0);
  await assert.rejects(connection.connect({ id: 8 }, false), /Ligue o bot/);
});

test("DEBUG chega ao hook, 401 suspende a aba e o painel lê a amostra sem credenciais", async () => {
  const { a, main, game, logs, read, traffic, connection } = await fixture();
  await a.commit({ debug: true }, 0);
  await main.fetch(url, { headers: { Authorization: "Bearer valor-ficticio" } });
  const rows = await read();
  assert.equal(game.sessionExpired, true);
  await assert.rejects(connection.connect({ id: 8 }, false), /Sessão expirada/);
  assert.ok(logs.summary().some((e) => e.source === "Hook" && e.category === "Sessão"));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, 401);
  assert.equal(rows[0].sample, "native");
  assert.doesNotMatch(JSON.stringify([rows, traffic]), /valor-ficticio|Bearer/);
});

test(
  "perder a confirmação do histórico não duplica a linha nem repete a chamada do jogo",
  { timeout: 5000 },
  async () => {
    const { main, read, lose, receipts, calls, retried } = await fixture();
    lose();
    await main.fetch(url);
    await read();
    await retried;
    const rows = await read();
    assert.equal(receipts.length, 2);
    assert.ok(receipts.every((r) => r.answer === true && r.key === receipts[0].key));
    assert.equal(rows.length, 1);
    assert.equal(calls(), 1);
  }
);

test("edições divergentes do teto de forja mantêm a primeira confirmação e informam o conflito", async () => {
  const { a, b, db, game } = await fixture();
  const results = await Promise.allSettled([
    a.edit("maxFuseRarity", null, 2, 3, 3, ""),
    b.edit("maxFuseRarity", null, 4, 3, 3, "")
  ]);
  const winner = results.findIndex((r) => r.status === "fulfilled");
  assert.notEqual(winner, -1);
  assert.equal(results[1 - winner].reason?.conflict, true);
  assert.equal(db.riftPrefRevision, 1);
  assert.equal(game.maxFuseRarity, [2, 4][winner]);
  assert.equal(db.maxFuseRarity, game.maxFuseRarity);
});

test("desativar DEBUG antes da leitura interrompe a emissão de logs pelo hook", async () => {
  const { a, main, traffic, read } = await fixture();
  await a.commit({ debug: true }, 0);
  await a.commit({ debug: false }, 1);
  await main.fetch(url, { headers: { Authorization: "Bearer valor-ficticio" } });
  await read();
  assert.ok(traffic.some((m) => m.type === "RIFTSTREAM_AUTH_READY"));
  assert.ok(!traffic.some((m) => m.type === "RIFTSTREAM_DEBUG_LOG"));
});
