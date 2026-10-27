/**
 * Identifier generation.
 *
 * `expo-crypto` gives us platform-grade randomness, and the timestamp prefix
 * keeps ids sortable by creation order, which makes debugging the local SQLite
 * database far easier.
 */

import * as Crypto from 'expo-crypto';

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

export function createId(prefix?: string): string {
  const bytes = Crypto.getRandomBytes(12);
  let encoded = '';

  for (const byte of bytes) {
    encoded += ALPHABET[byte % ALPHABET.length];
  }

  const stamp = Date.now().toString(36);
  return prefix ? `${prefix}_${stamp}${encoded}` : `${stamp}${encoded}`;
}

export function taskId(): string {
  return createId('tsk');
}

export function stepId(): string {
  return createId('stp');
}

export function checkInId(): string {
  return createId('chk');
}
