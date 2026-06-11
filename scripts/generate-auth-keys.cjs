#!/usr/bin/env node
// Generates the JWT_PRIVATE_KEY and JWKS values Convex Auth needs.
// Usage: node scripts/generate-auth-keys.cjs
const { generateKeyPairSync } = require("crypto");

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const pkcs8 = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const jwk = publicKey.export({ format: "jwk" });

console.log("JWT_PRIVATE_KEY:\n");
console.log(pkcs8.trimEnd().replace(/\n/g, " "));
console.log("\nJWKS:\n");
console.log(JSON.stringify({ keys: [{ use: "sig", alg: "RS256", ...jwk }] }));
