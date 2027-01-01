(function () {
    'use strict';

    const synth = window.speechSynthesis || null;

    const PIECE_CHARS = 220;

    function pieces(text) {
        const clean = String(text || '').replace(/\s+/g, ' ').trim();
        const out = [];
        let held = '';
        const push = (piece) => {
            if (!held) held = piece;
            else if (held.length + 1 + piece.length <= PIECE_CHARS) held += ' ' + piece;
            else {
                out.push(held);
                held = piece;
            }
        };
        const sentences = clean
            .replace(/([.!?]+["”’)\]]*) /g, '$1\n')
            .replace(/([。！？]+["”’」』）)\]]*)/g, '$1\n')
            .split('\n');
        for (const found of sentences) {
            let rest = found.trim();
            while (rest.length > PIECE_CHARS) {
                const head = rest.slice(0, PIECE_CHARS);
                let cut = Math.max(head.lastIndexOf(', '), head.lastIndexOf('; '), head.lastIndexOf(': ')) + 1;
                if (cut < PIECE_CHARS / 3) cut = head.lastIndexOf(' ');
                if (cut < PIECE_CHARS / 3) cut = PIECE_CHARS;
                push(rest.slice(0, cut).trim());
                rest = rest.slice(cut).trim();
            }
            if (rest) push(rest);
        }
        if (held) out.push(held);
        return out;
    }

    const SCRIPTS = [
        [/[\uac00-\ud7af]/g, 'ko', []],
        [/[\u4e00-\u9fff]/g, 'zh', ['zh', 'zh-TW']],
        [/[\u0400-\u04ff]/g, 'ru', ['uk', 'be', 'bg', 'sr', 'mk', 'kk']],
        [/[\u0600-\u06ff]/g, 'ar', ['fa', 'ur', 'ps']],
        [/[\u0590-\u05ff]/g, 'he', []],
        [/[\u0370-\u03ff]/g, 'el', []],
        [/[\u0900-\u097f]/g, 'hi', ['mr', 'ne']],
        [/[\u0e00-\u0e7f]/g, 'th', []]
    ];

    function languageFor(text, app) {
        const count = (re) => (text.match(re) || []).length;
        const letters = count(/\p{L}/gu);
        if (!letters) return app;
        if (count(/[\u3040-\u30ff]/g) && count(/[\u3040-\u30ff\u4e00-\u9fff]/g) * 3 >= letters) return 'ja';
        for (const [re, code, near] of SCRIPTS) {
            if (count(re) * 3 >= letters) return near.includes(app) ? app : code;
        }
        return app;
    }

    let run = 0;

    const Speech = {
        speakingId: null,
        onSpeakChange: null,
        pieces,
        languageFor,

        canSpeak() { return !!synth; },

        voices() {
            if (!synth) return [];
            try { return synth.getVoices() || []; } catch (_) { return []; }
        },

        speak(id, text, options) {
            if (!synth) return false;
            const opts = options || {};
            this.stopSpeaking();
            const clean = String(text || '')
                .replace(/```[\s\S]*?```/g, ' code block ')
                .replace(/`([^`]+)`/g, '$1')
                .replace(/!\[[^\]]*\]\([^)]*\)/g, ' image ')
                .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
                .replace(/[#*_>|~]/g, '');
            const parts = pieces(clean);
            if (!parts.length) return false;
            const mine = ++run;
            const voice = opts.voiceUri ? this.voices().find(v => v.voiceURI === opts.voiceUri) : null;
            const app = (window.NymbotI18n && window.NymbotI18n.lang) || 'en';
            const lang = voice ? voice.lang : languageFor(clean, app);
            const done = () => {
                if (mine !== run) return;
                run++;
                this.speakingId = null;
                if (this.onSpeakChange) this.onSpeakChange(null);
            };
            const say = (i) => {
                if (mine !== run) return;
                if (i >= parts.length) return done();
                const u = new SpeechSynthesisUtterance(parts[i]);
                u.rate = opts.rate || 1;
                u.pitch = opts.pitch || 1;
                if (lang) u.lang = lang;
                if (voice) u.voice = voice;
                u.onend = () => say(i + 1);
                u.onerror = done;
                this.utterance = u;
                synth.speak(u);
            };
            this.speakingId = id;
            if (this.onSpeakChange) this.onSpeakChange(id);
            try { say(0); } catch (_) {
                done();
                return false;
            }
            return true;
        },

        stopSpeaking() {
            if (!synth) return;
            run++;
            try { synth.cancel(); } catch (_) { }
            if (this.speakingId !== null) {
                this.speakingId = null;
                if (this.onSpeakChange) this.onSpeakChange(null);
            }
        },

        toggleSpeak(id, text, options) {
            if (this.speakingId === id) { this.stopSpeaking(); return false; }
            return this.speak(id, text, options);
        }
    };

    window.NymbotSpeech = Speech;
})();
