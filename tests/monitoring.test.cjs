const test = require("node:test"),
  assert = require("node:assert/strict");
for (const file of ["routes", "history", "monitoring"]) require("../dist/extension/" + file + ".js");
const H = globalThis.RiftHistory,
  M = globalThis.RiftMonitoring;
const row = (x = {}, at = 100) =>
  H.normalize(
    {
      op: "HIGH_FORGE",
      status: 200,
      ms: 50,
      source: "bot",
      slot: "weapon",
      tier: 6,
      scroll: "great_20",
      ...x
    },
    at
  );
test("telemetria descarta texto livre e custos de erro", () => {
  const e = row({ slot: "token", scroll: "privado", confirmed: -5, estimate: 99, body: { secret: true } });
  assert.equal(e.estimate, 99);
  assert.doesNotMatch(JSON.stringify(e), /token|privado|secret|confirmed/);
  assert.equal(row({ status: 400, confirmed: 99 }).confirmed, undefined);
});
test("sorte separa pergaminho e peça, aplica Wilson e compara apenas chances observadas", () => {
  const list = M.luck([
    row({ chance: 0.3, confirmed: 20 }),
    row({ lost: true, kept: true, chance: 0.5, estimate: 10 }),
    row({ lost: true, estimate: 30 }),
    row({ status: 400 }),
    row({ scroll: "none" }),
    row({ slot: "ring" }),
    row({ tier: 7 })
  ]);
  assert.equal(list.length, 4);
  const g = list[0];
  assert.deepEqual(
    [g.wins, g.kept, g.losses, g.known, g.actual, g.expected, g.run, g.worst, g.cost],
    [1, 1, 1, 2, 1, 0.8, -2, 2, 60]
  );
  assert.deepEqual(M.wilson(1, 3), [6.15, 79.23]);
  assert.equal(list[1].cost, null);
});
test("finanças não descontam estimativa nem duplicam preços", () => {
  const [h, f] = M.finance(
    [row({ confirmed: 20, estimate: 23 }), row({ estimate: 10 }), row({ status: 500 })],
    [{ at: 0, spent: 40, income: 9 }]
  );
  assert.deepEqual([h.unattributed, f.confirmed, f.estimated], [20, 20, 10]);
});
test("sessões não sobrepõem fronteiras e ignoram amostras", () => {
  const [b, a] = M.sessions(
    [
      { start: 1, end: 200 },
      { start: 200, net: -6, samples: 1 }
    ],
    [
      row({ consumed: 4, created: 1 }),
      row({ sample: "cache" }),
      row({ op: "MISSIONS_CLAIM" }, 200),
      row({ op: "DUEL_FIGHT", status: 500 }, 201)
    ],
    3600200
  );
  assert.deepEqual(
    [a.calls, a.consumed, a.created, a.rolls, b.missions, b.errors, b.errorRate, b.perHour],
    [1, 4, 1, 1, 1, 1, 50, -6]
  );
});
test("CSV inclui colunas opcionais, escapa aspas e neutraliza fórmulas", () => {
  const csv = M.csv([{ a: '=1+"2"' }, { b: -4 }]);
  assert.equal(csv, '\ufeff"a";"b"\r\n"\'=1+""2""";""\r\n"";"-4"');
});

test("relatório isola HTTP, roletas e intervalos observados de sessões antigas", () => {
  const [r, legacy] = M.sessions(
    [
      { start: 1, end: 50 },
      {
        start: 60,
        health: { operational: 60000, recovering: 30000, unavailable: 10000, checks: 4, recoveries: 1 }
      }
    ],
    [
      row({ op: "FORGE" }),
      row({ lost: true }),
      row({ lost: true, kept: true }),
      row({ status: 500 }),
      row({ status: 0 }),
      row({ source: "game" })
    ],
    200060
  );
  assert.deepEqual(
    [r.operational, r.recovering, r.unavailable, r.unknown, r.coverage, r.availability],
    [60, 30, 10, 100, 50, 60]
  );
  assert.deepEqual([r.forges, r.highForges, r.rolls, r.losses, r.errors, r.httpErrors], [1, 2, 2, 1, 2, 1]);
  assert.equal(legacy.availability, null);
  assert.equal(legacy.operational, null);
  assert.match(M.csv([r]), /highForges/);
});
