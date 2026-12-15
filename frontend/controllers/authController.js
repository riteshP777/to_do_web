(function () {
    const THEME_STORAGE_KEY = 'aura_todo_theme';

    function initLandingPage() {
        const savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
        const theme = savedTheme || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
        document.documentElement.setAttribute('data-theme', theme);

        if (window.AuraAuth && window.AuraAuth.getIdToken()) {
            window.location.replace('/home.html');
            return;
        }

        const themeToggleBtn = document.getElementById('theme-toggle-btn');
        if (themeToggleBtn) {
            themeToggleBtn.addEventListener('click', () => {
                const current = document.documentElement.getAttribute('data-theme');
                const next = current === 'dark' ? 'light' : 'dark';
                document.documentElement.setAttribute('data-theme', next);
                localStorage.setItem(THEME_STORAGE_KEY, next);
            });
        }

        const bindClick = (id, handler) => {
            const el = document.getElementById(id);
            if (el) el.addEventListener('click', handler);
        };

        bindClick('login-btn', () => window.AuraAuth.login());
        bindClick('hero-login-btn', () => window.AuraAuth.login());
        bindClick('signup-btn', () => window.AuraAuth.signup());
        bindClick('hero-signup-btn', () => window.AuraAuth.signup());
    }

    document.addEventListener('DOMContentLoaded', initLandingPage);
})();
