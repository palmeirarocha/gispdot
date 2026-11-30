function encryptionKey(): Promise<CryptoKey> {
  const encodedKey = Deno.env.get("UAZAPI_CONFIG_ENCRYPTION_KEY");
  if (!encodedKey) throw new Error("encryption_key_missing");
  let keyBytes: Uint8Array;
  try {
    keyBytes = Uint8Array.from(atob(encodedKey), (character) => character.charCodeAt(0));
  } catch {
    throw new Error("encryption_key_invalid");
  }
  if (keyBytes.length !== 32) throw new Error("encryption_key_invalid");
  return crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

function encodeBase64(value: Uint8Array): string {
  let binary = "";
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export async function encryptSecret(value: string): Promise<{ ciphertext: string; iv: string }> {
  const key = await encryptionKey();
  const ivBytes = crypto.getRandomValues(new Uint8Array(12));
  const ciphertextBytes = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: ivBytes },
    key,
    new TextEncoder().encode(value),
  ));
  return { ciphertext: encodeBase64(ciphertextBytes), iv: encodeBase64(ivBytes) };
}

export async function decryptSecret(ciphertext: string, iv: string): Promise<string> {
  const key = await encryptionKey();
  let ciphertextBytes: Uint8Array;
  let ivBytes: Uint8Array;
  try {
    ciphertextBytes = Uint8Array.from(atob(ciphertext), (character) => character.charCodeAt(0));
    ivBytes = Uint8Array.from(atob(iv), (character) => character.charCodeAt(0));
  } catch {
    throw new Error("encrypted_value_invalid");
  }
  if (ivBytes.length !== 12 || ciphertextBytes.length < 16) {
    throw new Error("encrypted_value_invalid");
  }
  try {
    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: ivBytes },
      key,
      ciphertextBytes,
    );
    return new TextDecoder().decode(plaintext);
  } catch {
    throw new Error("decryption_failed");
  }
}
