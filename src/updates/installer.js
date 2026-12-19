/** @fileoverview Instala releases oficiais em uma pasta explicitamente autorizada, com cópia de recuperação. */
import { hash, fetchRelease } from "./modules/download.js";
import { unpack } from "./modules/archive.js";
import { verifyFolder, apply, restore } from "./modules/recovery.js";
globalThis.RiftInstaller = { hash, fetchRelease, unpack, verifyFolder, apply, restore };
