(function () {
    const CATEGORIES = {
        personal: { name: 'Personal', color: '#8b5cf6', gradientEnd: '#ec4899' },
        work: { name: 'Work', color: '#0ea5e9', gradientEnd: '#4f46e5' },
        shopping: { name: 'Shopping', color: '#ec4899', gradientEnd: '#f59e0b' },
        fitness: { name: 'Fitness', color: '#10b981', gradientEnd: '#059669' }
    };

    const PRIORITY_WEIGHTS = {
        high: 3,
        medium: 2,
        low: 1
    };

    const THEME_STORAGE_KEY = 'aura_todo_theme';
    const LEGACY_TODOS_KEY = 'aura_todos';
    const MIGRATION_DISMISSED_KEY = 'aura_todos_migration_dismissed';

    const state = {
        todos: [],
        filter: 'all',
        search: '',
        sortBy: 'date-created-desc',
        selectedCategory: 'personal',
        modalSelectedCategory: 'personal',
        theme: 'dark'
    };

    function getFilteredAndSortedTodos() {
        let processedTodos = [...state.todos];

        if (state.filter === 'pending') {
            processedTodos = processedTodos.filter((todo) => !todo.completed);
        } else if (state.filter === 'completed') {
            processedTodos = processedTodos.filter((todo) => todo.completed);
        } else if (state.filter === 'starred') {
            processedTodos = processedTodos.filter((todo) => todo.starred);
        }

        if (state.search) {
            const query = state.search.toLowerCase();
            processedTodos = processedTodos.filter((todo) => todo.title.toLowerCase().includes(query));
        }

        processedTodos.sort((a, b) => {
            if (state.sortBy === 'date-created-desc') {
                return b.dateCreated - a.dateCreated;
            }
            if (state.sortBy === 'date-created-asc') {
                return a.dateCreated - b.dateCreated;
            }
            if (state.sortBy === 'due-date-asc') {
                if (!a.dueDate) return 1;
                if (!b.dueDate) return -1;
                return new Date(a.dueDate) - new Date(b.dueDate);
            }
            if (state.sortBy === 'priority-desc') {
                return PRIORITY_WEIGHTS[b.priority] - PRIORITY_WEIGHTS[a.priority];
            }
            return 0;
        });

        return processedTodos;
    }

    function getStats() {
        const total = state.todos.length;
        const completed = state.todos.filter((t) => t.completed).length;
        const pending = total - completed;
        const starred = state.todos.filter((t) => t.starred).length;
        const percent = total > 0 ? Math.round((completed / total) * 100) : 0;

        return { total, completed, pending, starred, percent };
    }

    function findTodoById(id) {
        return state.todos.find((t) => t.id === id) || null;
    }

    async function fetchTasks() {
        const data = await window.AuraAuth.api('/tasks');
        state.todos = Array.isArray(data?.tasks) ? data.tasks : [];
        return state.todos;
    }

    async function createTask(payload) {
        const data = await window.AuraAuth.api('/tasks', {
            method: 'POST',
            body: JSON.stringify(payload)
        });
        return data.task;
    }

    async function updateTask(id, updates) {
        const data = await window.AuraAuth.api(`/tasks/${encodeURIComponent(id)}`, {
            method: 'PUT',
            body: JSON.stringify(updates)
        });
        return data.task;
    }

    async function deleteTask(id) {
        await window.AuraAuth.api(`/tasks/${encodeURIComponent(id)}`, {
            method: 'DELETE'
        });
    }

    async function importTasks(tasks) {
        return window.AuraAuth.api('/tasks/import', {
            method: 'POST',
            body: JSON.stringify({ tasks })
        });
    }

    function getLegacyLocalTasks() {
        const raw = localStorage.getItem(LEGACY_TODOS_KEY);
        if (!raw) return [];
        try {
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    }

    function clearLegacyLocalTasks() {
        localStorage.removeItem(LEGACY_TODOS_KEY);
    }

    function isMigrationDismissed() {
        return localStorage.getItem(MIGRATION_DISMISSED_KEY) === 'true';
    }

    function dismissMigration() {
        localStorage.setItem(MIGRATION_DISMISSED_KEY, 'true');
    }

    function resolveTheme() {
        const savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
        if (savedTheme) {
            state.theme = savedTheme;
            return savedTheme;
        }
        const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        state.theme = prefersDark ? 'dark' : 'light';
        return state.theme;
    }

    function saveTheme(theme) {
        state.theme = theme;
        localStorage.setItem(THEME_STORAGE_KEY, theme);
    }

    window.AuraTaskModel = {
        CATEGORIES,
        state,
        getFilteredAndSortedTodos,
        getStats,
        findTodoById,
        fetchTasks,
        createTask,
        updateTask,
        deleteTask,
        importTasks,
        getLegacyLocalTasks,
        clearLegacyLocalTasks,
        isMigrationDismissed,
        dismissMigration,
        resolveTheme,
        saveTheme
    };
})();
