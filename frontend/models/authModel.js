(function () {
    const STORAGE_KEYS = {
        idToken: 'aura_id_token',
        accessToken: 'aura_access_token',
        refreshToken: 'aura_refresh_token',
        expiresAt: 'aura_token_expires_at',
        pkceVerifier: 'aura_pkce_verifier',
        oauthState: 'aura_oauth_state'
    };

    function getConfig() {
        if (!window.AURA_CONFIG) {
            throw new Error('Missing window.AURA_CONFIG from config.js');
        }
        return window.AURA_CONFIG;
    }

    function base64UrlEncode(buffer) {
        const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
        let binary = '';
        for (let i = 0; i < bytes.byteLength; i++) {
            binary += String.fromCharCode(bytes[i]);
        }
        return btoa(binary)
            .replace(/\+/g, '-')
            .replace(/\//g, '_')
            .replace(/=+$/, '');
    }

    function generateRandomString(byteLength = 48) {
        const bytes = new Uint8Array(byteLength);
        crypto.getRandomValues(bytes);
        return base64UrlEncode(bytes);
    }

    async function generateCodeChallenge(verifier) {
        const data = new TextEncoder().encode(verifier);
        const digest = await crypto.subtle.digest('SHA-256', data);
        return base64UrlEncode(digest);
    }

    function decodeJwtPayload(token) {
        if (!token) return null;
        try {
            const payload = token.split('.')[1];
            const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
            const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
            return JSON.parse(atob(padded));
        } catch {
            return null;
        }
    }

    function clearSession() {
        Object.values(STORAGE_KEYS).forEach((key) => {
            localStorage.removeItem(key);
            sessionStorage.removeItem(key);
        });
    }

    function getIdToken() {
        const token = localStorage.getItem(STORAGE_KEYS.idToken);
        const expiresAt = Number(localStorage.getItem(STORAGE_KEYS.expiresAt) || 0);
        if (!token || Date.now() >= expiresAt - 30000) {
            return null;
        }
        return token;
    }

    function getUserInfo() {
        const token = getIdToken();
        return decodeJwtPayload(token);
    }

    async function startAuthFlow(endpoint = '/oauth2/authorize') {
        const cfg = getConfig();
        const verifier = generateRandomString(48);
        const state = generateRandomString(24);
        const challenge = await generateCodeChallenge(verifier);

        sessionStorage.setItem(STORAGE_KEYS.pkceVerifier, verifier);
        sessionStorage.setItem(STORAGE_KEYS.oauthState, state);

        const params = new URLSearchParams({
            response_type: 'code',
            client_id: cfg.CLIENT_ID,
            redirect_uri: cfg.REDIRECT_URI,
            scope: cfg.SCOPES || 'openid email profile',
            code_challenge_method: 'S256',
            code_challenge: challenge,
            state
        });

        window.location.assign(`${cfg.COGNITO_DOMAIN}${endpoint}?${params.toString()}`);
    }

    function login() {
        return startAuthFlow('/oauth2/authorize');
    }

    function signup() {
        return startAuthFlow('/signup');
    }

    async function exchangeCodeForTokens(code) {
        const cfg = getConfig();
        const verifier = sessionStorage.getItem(STORAGE_KEYS.pkceVerifier);
        if (!verifier) {
            throw new Error('Missing PKCE code verifier. Please log in again.');
        }

        const body = new URLSearchParams({
            grant_type: 'authorization_code',
            client_id: cfg.CLIENT_ID,
            code,
            redirect_uri: cfg.REDIRECT_URI,
            code_verifier: verifier
        });

        const res = await fetch(`${cfg.COGNITO_DOMAIN}/oauth2/token`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: body.toString()
        });

        if (!res.ok) {
            const errText = await res.text();
            throw new Error(`Token exchange failed (${res.status}): ${errText}`);
        }

        const tokens = await res.json();
        const expiresInMs = Number(tokens.expires_in || 3600) * 1000;

        localStorage.setItem(STORAGE_KEYS.idToken, tokens.id_token);
        if (tokens.access_token) {
            localStorage.setItem(STORAGE_KEYS.accessToken, tokens.access_token);
        }
        if (tokens.refresh_token) {
            localStorage.setItem(STORAGE_KEYS.refreshToken, tokens.refresh_token);
        }
        localStorage.setItem(STORAGE_KEYS.expiresAt, String(Date.now() + expiresInMs));

        sessionStorage.removeItem(STORAGE_KEYS.pkceVerifier);
        sessionStorage.removeItem(STORAGE_KEYS.oauthState);
    }

    async function requireAuth() {
        const url = new URL(window.location.href);
        const errorParam = url.searchParams.get('error');
        const code = url.searchParams.get('code');
        const returnedState = url.searchParams.get('state');

        if (errorParam) {
            clearSession();
            window.location.replace(getConfig().LOGOUT_URI);
            return false;
        }

        if (code) {
            const expectedState = sessionStorage.getItem(STORAGE_KEYS.oauthState);
            if (!expectedState || returnedState !== expectedState) {
                clearSession();
                window.location.replace(getConfig().LOGOUT_URI);
                return false;
            }

            try {
                await exchangeCodeForTokens(code);
                window.history.replaceState({}, document.title, window.location.pathname);
                return true;
            } catch (err) {
                console.error(err);
                clearSession();
                window.location.replace(getConfig().LOGOUT_URI);
                return false;
            }
        }

        if (!getIdToken()) {
            clearSession();
            window.location.replace(getConfig().LOGOUT_URI);
            return false;
        }

        return true;
    }

    function logout() {
        const cfg = getConfig();
        clearSession();
        const params = new URLSearchParams({
            client_id: cfg.CLIENT_ID,
            logout_uri: cfg.LOGOUT_URI
        });
        window.location.assign(`${cfg.COGNITO_DOMAIN}/logout?${params.toString()}`);
    }

    async function api(path, options = {}) {
        const cfg = getConfig();
        const token = getIdToken();
        if (!token) {
            logout();
            throw new Error('Session expired. Redirecting to login.');
        }

        const headers = {
            ...(options.headers || {}),
            Authorization: `Bearer ${token}`
        };

        if (options.body && !headers['Content-Type']) {
            headers['Content-Type'] = 'application/json';
        }

        const res = await fetch(`${cfg.API_BASE_URL}${path}`, {
            ...options,
            headers
        });

        if (res.status === 401) {
            logout();
            throw new Error('Unauthorized (401). Redirecting to login.');
        }

        const text = await res.text();
        let data = null;
        try {
            data = text ? JSON.parse(text) : null;
        } catch {
            data = { error: text };
        }

        if (!res.ok) {
            throw new Error(data?.error || `Request failed with status ${res.status}`);
        }

        return data;
    }

    window.AuraAuth = {
        login,
        signup,
        logout,
        requireAuth,
        getIdToken,
        getUserInfo,
        api
    };
})();
