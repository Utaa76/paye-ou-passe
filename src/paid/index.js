// Tables de l'offre complète. Sans accès, le serveur envoie à la place « export const PAID = null; » (server/server.js).
import { MODEL } from './cashmodel.js';
import { BB3, BB3_RARE, JAM3, SB3, SB3_RARE } from './threeway.js';
import { MTT } from './mttmodel.js';
import { LIMP } from './limpmodel.js';
import { DEFEND, RAISE } from './raisemodel.js';
export const PAID = { MODEL, BB3, BB3_RARE, JAM3, SB3, SB3_RARE, MTT, LIMP, DEFEND, RAISE };
