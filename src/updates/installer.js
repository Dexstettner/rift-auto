import keys from "../../release-keys.json";
/** @fileoverview Instala releases oficiais em uma pasta explicitamente autorizada, com cópia de recuperação. */
import { hash, fetchRelease as download } from "./modules/download.js";
import { unpack } from "./modules/archive.js";
import { verifyFolder, apply, restore } from "./modules/recovery.js";
const fetchRelease = (version, beta, report) => download(version, beta, report, keys);
globalThis.RiftInstaller = { hash, fetchRelease, unpack, verifyFolder, apply, restore };
