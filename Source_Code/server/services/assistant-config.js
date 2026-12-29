'use strict';
/**
 * The voice assistant this Orion talks to, from Settings > AI: a name for the menu, its address and its key.
 * Kept in its own private file because /api/settings can be read without signing in. The environment
 * (ASSISTANT_URL, ASSISTANT_KEY) counts until something is saved in Settings. ASSISTANT_KEY_HEADER names the header an
 * assistant expects its key in.
 */
const fs = require('fs');
const path = require('path');

const NAME = 'AI Assistant';
const NAME_LENGTH = 40;

class AssistantConfig {
  constructor(folder, env = process.env) {
    this.file = path.join(folder, 'assistant.json');
    this.first = { name: NAME, url: env.ASSISTANT_URL || '', key: env.ASSISTANT_KEY || '' };
    this.keyHeader = env.ASSISTANT_KEY_HEADER || 'X-Assistant-Key';
    this.saved = {};
    try { this.saved = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (error) {
      if (error.code !== 'ENOENT') console.error('[Assistant] settings not read:', error.message);
    }
  }

  get() { return { ...this.first, ...this.saved, keyHeader: this.keyHeader }; }

  /** What a browser may know. The key stays here. */
  describe() {
    const { name, url, key } = this.get();
    return { ready: Boolean(url && key), name, url, hasKey: Boolean(key) };
  }

  async save({ name, url, key }) {
    const next = { ...this.saved };
    if (typeof name === 'string') next.name = name.trim().slice(0, NAME_LENGTH) || NAME;
    if (typeof url === 'string') {
      const address = url.trim().replace(/\/+$/, '');
      if (address && !/^https?:\/\/[^\s/]+/i.test(address)) throw new Error('The address must start with http:// or https://');
      // A key belongs to one assistant: never sent on to another address.
      if (address !== this.get().url && !key) next.key = '';
      next.url = address;
    }
    if (typeof key === 'string' && key.trim()) next.key = key.trim();
    await fs.promises.writeFile(`${this.file}.new`, JSON.stringify(next), { mode: 0o600 });
    await fs.promises.rename(`${this.file}.new`, this.file);
    this.saved = next;
  }
}

module.exports = { AssistantConfig };
