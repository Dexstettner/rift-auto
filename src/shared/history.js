/** @fileoverview Histórico local de chamadas do Rift Auto, compartilhado pelas abas do perfil. */
import { routes, windows, rolls } from "./modules/history-schema.js";
import { normalize } from "./modules/normalize.js";
import { summarize } from "./modules/aggregate.js";
import { transact } from "./modules/retention.js";
globalThis.RiftHistory = { routes, windows, rolls, normalize, summarize, transact };
