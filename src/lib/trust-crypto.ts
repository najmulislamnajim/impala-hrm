/**
 * Trustline encryption. It runs in the browser, so the server only ever stores ciphertext.
 * Each case has its own AES-256 key. That key is locked twice: for the committee's RSA key and for the reporter's code.
 */
const enc = new TextEncoder();
const dec = new TextDecoder();
type Bytes = Uint8Array<ArrayBuffer>;
const b64 = (b: ArrayBuffer | Bytes) => { let s = ""; for (const x of new Uint8Array(b)) s += String.fromCharCode(x); return btoa(s); };
const raw = (s: string): Bytes => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const random = (n: number): Bytes => crypto.getRandomValues(new Uint8Array(n));
const RSA = { name: "RSA-OAEP", hash: "SHA-256" };

async function lock(key: CryptoKey, data: Bytes) {
  const iv = random(12);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, data));
  const out = new Uint8Array(12 + body.length);
  out.set(iv);
  out.set(body, 12);
  return b64(out);
}
const unlock = async (key: CryptoKey, text: string) => { const d = raw(text); return crypto.subtle.decrypt({ name: "AES-GCM", iv: d.slice(0, 12) }, key, d.slice(12)); };
async function fromSecret(secret: string, salt: Bytes) {
  const base = await crypto.subtle.importKey("raw", enc.encode(secret), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 600_000, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
const aes = (key: ArrayBuffer) => crypto.subtle.importKey("raw", key, "AES-GCM", false, ["encrypt", "decrypt"]);
const withSecret = async (secret: string, data: Bytes) => { const salt = random(16); return `${b64(salt)}.${await lock(await fromSecret(secret, salt), data)}`; };
const openSecret = async (secret: string, text: string) => { const [salt, body] = text.split("."); return unlock(await fromSecret(secret, raw(salt)), body); };

/** Makes the committee's key pair. The passphrase is never sent to the server and can't be recovered. */
export async function makeCommitteeKeys(passphrase: string) {
  const pair = await crypto.subtle.generateKey({ ...RSA, modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) }, true, ["encrypt", "decrypt"]);
  return { publicKey: b64(await crypto.subtle.exportKey("spki", pair.publicKey)), lockedPrivateKey: await withSecret(passphrase, new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey))) };
}
export const openCommitteeKey = async (locked: string, passphrase: string) => crypto.subtle.importKey("pkcs8", await openSecret(passphrase, locked), RSA, false, ["decrypt"]);
export const caseKeyForCommittee = async (privateKey: CryptoKey, committeeKey: string) => aes(await crypto.subtle.decrypt(RSA, privateKey, raw(committeeKey)));

const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
/** Twenty characters, which is 100 bits. Nobody can guess it. */
const newCode = () => Array.from(random(20), (x) => LETTERS[x % 32]).join("").replace(/(.{5})(?=.)/g, "$1-");
const tidy = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, "");
export async function codeHash(code: string) {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(`trustline:${tidy(code)}`)));
  return Array.from(h, (x) => x.toString(16).padStart(2, "0")).join("");
}
export const caseKeyForReporter = async (reporterKey: string, code: string) => aes(await openSecret(tidy(code), reporterKey));

export async function sealReport(publicKey: string, text: string, file?: string) {
  const key = random(32);
  const caseKey = await aes(key.buffer);
  const code = newCode();
  const pub = await crypto.subtle.importKey("spki", raw(publicKey), RSA, false, ["encrypt"]);
  return { code, codeHash: await codeHash(code), committeeKey: b64(await crypto.subtle.encrypt(RSA, pub, key)), reporterKey: await withSecret(tidy(code), key), cipher: await lock(caseKey, enc.encode(text)), fileCipher: file ? await lock(caseKey, enc.encode(file)) : null };
}
export const sealText = (key: CryptoKey, text: string) => lock(key, enc.encode(text));
export const openText = async (key: CryptoKey, cipher: string) => dec.decode(await unlock(key, cipher));
