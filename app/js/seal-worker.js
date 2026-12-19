importScripts('vendor/ml-kem.js', 'vendor/nostr-tools.js', 'vendor/nym-crypto.js');

function sealOne(text, sk, pk, kem) {
    if (kem) {
        try { return self.NymCrypto.pq2Encrypt(text, sk, pk, kem); } catch (_) { }
    }
    const T = self.NostrTools;
    return T.nip44.encrypt(text, T.nip44.getConversationKey(sk, pk));
}

function openOne(blob, sk, pk, candidates) {
    const NC = self.NymCrypto;
    if (NC.isPq2Payload(blob)) {
        let lastErr = null;
        for (const c of candidates) {
            try { return NC.pq2Decrypt(blob, pk, { sk, kemSk: c.kemSk, kemPk: c.kemPk }); } catch (e) { lastErr = e; }
        }
        throw lastErr || new Error('no kem key');
    }
    const T = self.NostrTools;
    return T.nip44.decrypt(blob, T.nip44.getConversationKey(sk, pk));
}

self.onmessage = (e) => {
    const d = e.data || {};
    try {
        const parts = Array.isArray(d.parts) ? d.parts : [];
        const out = d.op === 'seal'
            ? parts.map((p) => sealOne(p, d.sk, d.pk, d.kem || null))
            : parts.map((p) => openOne(p, d.sk, d.pk, Array.isArray(d.candidates) ? d.candidates : [])).join('');
        self.postMessage({ id: d.id, out });
    } catch (err) {
        self.postMessage({ id: d.id, error: String((err && err.message) || err || 'failed') });
    }
};
