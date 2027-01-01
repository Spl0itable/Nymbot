// The KEM key comes from a root independent of the signing key, whose pubkey is public (PQ-ROOT-SPEC.md).
(function () {
    'use strict';

    const C = window.NymbotConfig;
    const Store = window.NymbotStore;
    const NT = () => window.NostrTools;
    const NC = () => window.NymCrypto;

    function hex(bytes) {
        return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
    }

    function unhex(str) {
        const out = new Uint8Array(str.length / 2);
        for (let i = 0; i < out.length; i++) out[i] = parseInt(str.substr(i * 2, 2), 16);
        return out;
    }

    const EPOCH_SCAN = 12;
    const PREVIOUS_EPOCHS = 3;
    const EXTENSION_TRIES = 15;
    const EXTENSION_WAIT_MS = 200;

    const Identity = {
        pubkey: null,
        method: null,     // 'local' | 'nip07'
        remote: null,
        _sk: null,        // Uint8Array, local logins only
        _root: null,
        _kem: null,       // { publicKey, secretKey }
        _epoch: 0,
        // Set when the account advertises a KEM key this device cannot derive; announcing over it strands other devices.
        rootLocked: false,

        get skHex() { return this._sk ? hex(this._sk) : null; },
        get isLocal() { return this.method === 'local'; },
        get isRemote() { return this.method === 'nip46'; },
        get kemPk() { return this._kem ? this._kem.publicKey : null; },

        /// Returns false when there is no identity yet.
        restore() {
            const saved = Store.identity();
            if (!saved || !saved.pubkey) return false;
            if (saved.method === 'nip46') {
                const remote = window.NymbotNip46.restore(Store.signer());
                if (!remote || remote.pubkey !== saved.pubkey) return false;
                this.remote = remote;
            }
            this.pubkey = saved.pubkey;
            this.method = saved.method || 'local';
            if (saved.secret) this._sk = unhex(saved.secret);
            if (saved.root) this._root = unhex(saved.root);
            this._epoch = Math.max(0, Math.floor(Number(saved.epoch) || 0));
            this._deriveKem();
            return true;
        },

        generate(secret) {
            const sk = secret || NT().generateSecretKey();
            this._adopt(sk, NT().getPublicKey(sk), 'local', NC().pqGenerateRoot());
            return this.rootCode();
        },

        /// Reads a key without adopting it, so the caller can check the account's root first.
        readSecret(input) {
            if (input instanceof Uint8Array && input.length === 32) return Uint8Array.from(input);
            const text = String(input || '').trim();
            if (/^[0-9a-f]{64}$/i.test(text)) return unhex(text.toLowerCase());
            if (/^nsec1/.test(text)) {
                const d = NT().nip19.decode(text);
                if (d.type !== 'nsec') throw new Error(t('That is not a private key.'));
                return d.data;
            }
            throw new Error(t('Paste an nsec, or its 64-character hex form.'));
        },

        /// Pass `root` null when the account already has one; a second root strands everything sealed to the first.
        importSecret(input, root, epoch) {
            const sk = this.readSecret(input);
            const next = root === null ? null : (root || this._root || NC().pqGenerateRoot());
            this._adopt(sk, NT().getPublicKey(sk), 'local', next, epoch);
            this.rootLocked = !next;
        },

        async extension(again) {
            const found = () => (window.nostr && typeof window.nostr.getPublicKey === 'function' ? window.nostr : null);
            if (again) this._extensionMissing = false;
            for (let left = this._extensionMissing ? 0 : EXTENSION_TRIES; left > 0 && !found(); left--) {
                await new Promise((done) => setTimeout(done, EXTENSION_WAIT_MS));
            }
            this._extensionMissing = !found();
            if (this._extensionMissing) throw new Error(t('No Nostr extension found in this browser. Install Alby, nos2x or another NIP-07 signer, then reload this page.'));
            return found();
        },

        async extensionPubkey() {
            const ext = await this.extension(true);
            const pk = await ext.getPublicKey();
            if (!/^[0-9a-f]{64}$/i.test(pk || '')) throw new Error(t('The extension returned no key.'));
            if (!ext.nip44 || typeof ext.nip44.encrypt !== 'function') {
                throw new Error(t('This extension cannot do NIP-44 encryption, which private messages need.'));
            }
            return pk.toLowerCase();
        },

        async useExtension(root, epoch) {
            const pk = await this.extensionPubkey();
            const next = root === null ? null : (root || this._root || NC().pqGenerateRoot());
            this._adopt(null, pk, 'nip07', next, epoch);
            this.rootLocked = !next;
        },

        useRemote(remote, root, epoch) {
            if (!remote || !remote.pubkey) throw new Error(t('No signer is connected.'));
            const next = root === null ? null : (root || this._root || NC().pqGenerateRoot());
            if (this.remote && this.remote !== remote) this.remote.close();
            this.remote = remote;
            Store.setSigner(remote.session);
            this._adopt(null, remote.pubkey, 'nip46', next, epoch);
            this.rootLocked = !next;
        },

        disconnect() {
            if (this.remote) this.remote.close();
            this.remote = null;
            Store.clearSigner();
        },

        _adopt(sk, pubkey, method, root, epoch) {
            if (method !== 'nip46' && this.remote) this.disconnect();
            this._sk = sk;
            this.pubkey = pubkey;
            this.method = method;
            this._root = root;
            this._epoch = Math.max(0, Math.floor(Number(epoch) || 0));
            this._deriveKem();
            this._persist();
        },

        _persist() {
            Store.setIdentity({
                pubkey: this.pubkey,
                method: this.method,
                secret: this._sk ? hex(this._sk) : undefined,
                root: this._root ? hex(this._root) : undefined,
                epoch: this._epoch || 0
            });
        },

        _deriveKem() {
            this._kem = null;
            if (!this._root) return;
            try { this._kem = NC().pqKeypairFromRoot(this._root, this._epoch || 0); } catch (_) { }
        },

        kemAt(epoch) {
            if (!this._root) return null;
            try { return NC().pqKeypairFromRoot(this._root, Math.max(0, Math.floor(Number(epoch) || 0))).publicKey; }
            catch (_) { return null; }
        },

        epochMatching(announcedPk, hint) {
            if (!this._root || !announcedPk) return null;
            const order = [];
            if (hint != null && Number.isInteger(Number(hint)) && Number(hint) >= 0) order.push(Number(hint));
            for (let e = 0; e <= EPOCH_SCAN; e++) order.push(e);
            const tried = new Set();
            for (const epoch of order) {
                if (tried.has(epoch)) continue;
                tried.add(epoch);
                const pk = this.kemAt(epoch);
                if (pk && sameBytes(pk, announcedPk)) return epoch;
            }
            return null;
        },

        adoptEpoch(epoch) {
            const next = Math.max(0, Math.floor(Number(epoch) || 0));
            if (next === this._epoch && this._kem) return;
            this._epoch = next;
            this._deriveKem();
            this._persist();
        },

        kemCandidates() {
            const out = [];
            const epoch = this._epoch || 0;
            const floor = Math.max(0, epoch - PREVIOUS_EPOCHS);
            if (this._root) {
                for (let e = epoch; e >= floor; e--) {
                    try {
                        const kp = NC().pqKeypairFromRoot(this._root, e);
                        out.push({ kemSk: kp.secretKey, kemPk: kp.publicKey });
                    } catch (_) { }
                }
            }
            if (this._sk) {
                for (let e = epoch; e >= floor; e--) {
                    try {
                        const kp = NC().pqKeypairFromPrivkey(this._sk, e);
                        out.push({ kemSk: kp.secretKey, kemPk: kp.publicKey });
                    } catch (_) { }
                }
            }
            return out;
        },

        rootCode() {
            if (!this._root) return null;
            try { return NC().pqRootEncode(this._root); } catch (_) { return null; }
        },

        rootFingerprint() {
            if (!this._root) return null;
            try { return NC().pqRootFingerprint(this._root); } catch (_) { return null; }
        },

        /// Links this device to an existing account's root, pasted from the other app.
        adoptRootCode(code, epoch) {
            const bytes = NC().pqRootDecode(String(code || '').trim());
            this._root = bytes;
            if (epoch != null) this._epoch = Math.max(0, Math.floor(Number(epoch) || 0));
            this._deriveKem();
            this.rootLocked = false;
            this._persist();
        },

        /// The KEM key a code would produce, without adopting it.
        kemForCode(code, epoch) {
            try {
                const bytes = NC().pqRootDecode(String(code || '').trim());
                const pair = NC().pqKeypairFromRoot(bytes, Math.max(0, Math.floor(Number(epoch) || 0)));
                return pair ? pair.publicKey : null;
            } catch (_) { return null; }
        },

        newRootCode() {
            return NC().pqRootEncode(NC().pqGenerateRoot());
        },

        mintRoot(root) {
            this._root = root || NC().pqGenerateRoot();
            this._epoch = 0;
            this._deriveKem();
            this.rootLocked = false;
            this._persist();
            return this.rootCode();
        },

        canSign() {
            return !!(this._sk || this.remote || (this.pubkey && (window.nostr || (this.method === 'nip07' && !this._extensionMissing))));
        },

        async signEvent(event) {
            const evt = Object.assign({ pubkey: this.pubkey }, event);
            if (this._sk) return NT().finalizeEvent(evt, this._sk);
            if (this.remote) return this.remote.sign(evt);
            if (!this.canSign()) throw new Error(t('No signer is connected.'));
            const signed = await (await this.extension()).signEvent(evt);
            if (!signed || !signed.sig) throw new Error(t('The extension refused to sign.'));
            if (signed.pubkey && signed.pubkey !== this.pubkey) throw new Error(t('Your browser extension is using a different key. Switch it back to this account.'));
            return signed;
        },

        async encryptTo(peerPubkey, plaintext) {
            if (this._sk) {
                const T = NT();
                return T.nip44.encrypt(plaintext, T.nip44.getConversationKey(this._sk, peerPubkey));
            }
            if (this.remote) return this.remote.nip44Encrypt(peerPubkey, plaintext);
            return (await this.extension()).nip44.encrypt(peerPubkey, plaintext);
        },

        async decryptFrom(peerPubkey, payload) {
            if (this._sk) {
                const T = NT();
                return T.nip44.decrypt(payload, T.nip44.getConversationKey(this._sk, peerPubkey));
            }
            if (this.remote) return this.remote.nip44Decrypt(peerPubkey, payload);
            return (await this.extension()).nip44.decrypt(peerPubkey, payload);
        },

        forget() {
            if (this.remote) this.remote.close();
            this.remote = null;
            this.pubkey = null;
            this.method = null;
            this._sk = null;
            this._root = null;
            this._kem = null;
            this._epoch = 0;
            this.rootLocked = false;
        }
    };

    function sameBytes(a, b) {
        if (!a || !b || a.length !== b.length) return false;
        for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
        return true;
    }

    window.NymbotIdentity = Identity;
    window.NymbotHex = { hex, unhex };
})();
