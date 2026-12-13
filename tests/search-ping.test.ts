import assert from "node:assert/strict";
import { createVerify, generateKeyPairSync } from "node:crypto";
import { test } from "node:test";
import { INDEXNOW_KEY } from "../lib/indexnow";
import { chunks, googleAssertion, googleBudget, indexNowBody } from "../lib/server/search-ping";

test("IndexNow request body", () => {
  assert.match(INDEXNOW_KEY, /^[a-f0-9]{32}$/);
  const b = indexNowBody("https://techjobboard.dev", ["https://techjobboard.dev/jobs/1-a"]);
  assert.equal(b.host, "techjobboard.dev");
  assert.equal(b.keyLocation, "https://techjobboard.dev/indexnow.txt");
  assert.deepEqual(chunks([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
});

test("Google quota per run", () => {
  assert.equal(googleBudget(195, 0, 40), 40);
  assert.equal(googleBudget(195, 180, 40), 15);
  assert.equal(googleBudget(195, 250, 40), 0);
});

test("Google service account assertion is a valid RS256 JWT", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwt = googleAssertion({ client_email: "x@y.iam.gserviceaccount.com", private_key: privateKey.export({ type: "pkcs8", format: "pem" }).toString() }, 1000);
  const [h, p, sig] = jwt.split(".");
  assert.deepEqual(JSON.parse(Buffer.from(h, "base64url").toString()), { alg: "RS256", typ: "JWT" });
  const claims = JSON.parse(Buffer.from(p, "base64url").toString());
  assert.equal(claims.scope, "https://www.googleapis.com/auth/indexing");
  assert.equal(claims.exp, 4600);
  assert.ok(createVerify("RSA-SHA256").update(`${h}.${p}`).verify(publicKey, sig, "base64url"));
});
