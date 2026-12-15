(function () {
    const Model = window.AuraTaskModel;
    const View = window.AuraTodoView;
    const Confetti = window.AuraConfettiView;

    function render() {
        const processedTodos = Model.getFilteredAndSortedTodos();
        View.renderTasks(processedTodos, Model.CATEGORIES, {
            onToggleComplete: handleToggleComplete,
            onToggleStar: handleToggleStar,
            onEdit: openEditModal,
            onDelete: handleDeleteTodo
        });
        View.updateDashboardStats(Model.getStats());
    }

    function toggleTheme() {
        const currentTheme = document.documentElement.getAttribute('data-theme');
        const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
        View.setThemeAttribute(newTheme);
        Model.saveTheme(newTheme);
    }

    async function loadTasksFromApi() {
        View.setLoading(true);
        try {
            await Model.fetchTasks();
        } catch (err) {
            Model.state.todos = [];
            View.showStatusBanner(`Failed to load tasks: ${err.message}`);
        } finally {
            View.setLoading(false);
            render();
        }
    }

    function checkLegacyMigration() {
        if (Model.isMigrationDismissed()) return;
        const legacyTasks = Model.getLegacyLocalTasks();
        if (legacyTasks.length === 0) return;
        View.showMigrationBanner(legacyTasks.length);
    }

    async function handleImportLegacyTasks() {
        const legacyTasks = Model.getLegacyLocalTasks();
        if (legacyTasks.length === 0) {
            View.hideMigrationBanner();
            return;
        }

        View.setMigrationImporting(true);
        View.hideStatusBanner();

        try {
            await Model.importTasks(legacyTasks);
            Model.clearLegacyLocalTasks();
            View.hideMigrationBanner();
            await loadTasksFromApi();
        } catch (err) {
            View.showStatusBanner(`Import failed: ${err.message}`);
        } finally {
            View.setMigrationImporting(false);
        }
    }

    async function handleAddTodo(e) {
        e.preventDefault();
        const { todoInput, prioritySelect, dueDateInput, todoList } = View.elements;
        const title = todoInput.value.trim();
        if (!title) return;

        View.hideStatusBanner();
        const tempId = 'temp_' + Date.now() + '_' + Math.random().toString(36).slice(2, 9);
        const optimisticTodo = {
            id: tempId,
            title,
            completed: false,
            category: Model.state.selectedCategory,
            priority: prioritySelect.value,
            dueDate: dueDateInput.value ? dueDateInput.value : null,
            starred: false,
            dateCreated: Date.now(),
            dateCompleted: null
        };

        const previousTodos = [...Model.state.todos];
        Model.state.todos.push(optimisticTodo);
        render();

        View.resetCreateForm();
        Model.state.selectedCategory = 'personal';

        if (Model.state.sortBy === 'date-created-desc') {
            todoList.scrollTo({ top: 0, behavior: 'smooth' });
        }

        try {
            const createdTask = await Model.createTask({
                title: optimisticTodo.title,
                completed: optimisticTodo.completed,
                category: optimisticTodo.category,
                priority: optimisticTodo.priority,
                dueDate: optimisticTodo.dueDate,
                starred: optimisticTodo.starred,
                dateCreated: optimisticTodo.dateCreated,
                dateCompleted: optimisticTodo.dateCompleted
            });
            Model.state.todos = Model.state.todos.map((t) => (t.id === tempId ? createdTask : t));
            render();
        } catch (err) {
            Model.state.todos = previousTodos;
            render();
            View.showStatusBanner(`Could not create task: ${err.message}`);
        }
    }

    async function handleToggleComplete(id, checkboxElement) {
        if (id.startsWith('temp_')) return;
        View.hideStatusBanner();

        const target = Model.findTodoById(id);
        if (!target) return;

        const nowCompleted = !target.completed;
        const dateCompleted = nowCompleted ? Date.now() : null;

        if (nowCompleted) {
            const rect = checkboxElement.getBoundingClientRect();
            Confetti.trigger(rect.left + rect.width / 2, rect.top + rect.height / 2);
        }

        const previousTodos = [...Model.state.todos];
        Model.state.todos = Model.state.todos.map((todo) =>
            todo.id === id ? { ...todo, completed: nowCompleted, dateCompleted } : todo
        );

        setTimeout(() => {
            render();
        }, 250);

        try {
            const updatedTask = await Model.updateTask(id, { completed: nowCompleted, dateCompleted });
            Model.state.todos = Model.state.todos.map((t) => (t.id === id ? updatedTask : t));
            render();
        } catch (err) {
            Model.state.todos = previousTodos;
            render();
            View.showStatusBanner(`Could not update task: ${err.message}`);
        }
    }

    async function handleToggleStar(id) {
        if (id.startsWith('temp_')) return;
        View.hideStatusBanner();

        const target = Model.findTodoById(id);
        if (!target) return;

        const nextStarred = !target.starred;
        const previousTodos = [...Model.state.todos];
        Model.state.todos = Model.state.todos.map((todo) =>
            todo.id === id ? { ...todo, starred: nextStarred } : todo
        );
        render();

        try {
            const updatedTask = await Model.updateTask(id, { starred: nextStarred });
            Model.state.todos = Model.state.todos.map((t) => (t.id === id ? updatedTask : t));
            render();
        } catch (err) {
            Model.state.todos = previousTodos;
            render();
            View.showStatusBanner(`Could not update star status: ${err.message}`);
        }
    }

    function handleDeleteTodo(id, itemElement) {
        if (id.startsWith('temp_')) return;
        View.hideStatusBanner();
        itemElement.classList.add('removing');

        itemElement.addEventListener('animationend', async (e) => {
            if (e.animationName !== 'slideOut') return;

            const previousTodos = [...Model.state.todos];
            Model.state.todos = Model.state.todos.filter((todo) => todo.id !== id);
            render();

            try {
                await Model.deleteTask(id);
            } catch (err) {
                Model.state.todos = previousTodos;
                render();
                View.showStatusBanner(`Could not delete task: ${err.message}`);
            }
        });
    }

    function openEditModal(todo) {
        if (todo.id.startsWith('temp_')) return;
        Model.state.modalSelectedCategory = todo.category;
        View.openEditModal(todo, Model.CATEGORIES, (key) => {
            Model.state.modalSelectedCategory = key;
        });
    }

    async function handleSaveEdit(e) {
        e.preventDefault();
        const { editTodoIdInput, editTitleInput, editPrioritySelect, editDueDateInput } = View.elements;
        const id = editTodoIdInput.value;
        const title = editTitleInput.value.trim();
        if (!title || id.startsWith('temp_')) return;

        View.hideStatusBanner();
        const updates = {
            title,
            category: Model.state.modalSelectedCategory,
            priority: editPrioritySelect.value,
            dueDate: editDueDateInput.value ? editDueDateInput.value : null
        };

        const previousTodos = [...Model.state.todos];
        Model.state.todos = Model.state.todos.map((todo) =>
            todo.id === id ? { ...todo, ...updates } : todo
        );
        View.closeEditModal();
        render();

        try {
            const updatedTask = await Model.updateTask(id, updates);
            Model.state.todos = Model.state.todos.map((t) => (t.id === id ? updatedTask : t));
            render();
        } catch (err) {
            Model.state.todos = previousTodos;
            render();
            View.showStatusBanner(`Could not save task changes: ${err.message}`);
        }
    }

    async function handleClearCompleted() {
        const completedTodos = Model.state.todos.filter((t) => t.completed && !t.id.startsWith('temp_'));
        if (completedTodos.length === 0) return;

        View.hideStatusBanner();
        const previousTodos = [...Model.state.todos];
        const completedIds = new Set(completedTodos.map((t) => t.id));

        Model.state.todos = Model.state.todos.filter((t) => !completedIds.has(t.id));
        render();

        const results = await Promise.allSettled(
            completedTodos.map((t) => Model.deleteTask(t.id))
        );

        const failedIds = new Set();
        results.forEach((result, idx) => {
            if (result.status === 'rejected') {
                failedIds.add(completedTodos[idx].id);
            }
        });

        if (failedIds.size > 0) {
            const restored = previousTodos.filter((t) => failedIds.has(t.id));
            Model.state.todos = [...Model.state.todos, ...restored];
            render();
            View.showStatusBanner(`Failed to delete ${failedIds.size} completed task(s).`);
        }
    }

    function setupCategoryPills() {
        const pills = View.elements.categoryPillsContainer.querySelectorAll('.pill');
        pills.forEach((pill) => {
            pill.addEventListener('click', () => {
                pills.forEach((p) => p.classList.remove('active'));
                pill.classList.add('active');
                Model.state.selectedCategory = pill.dataset.category;
            });
        });
    }

    function setupEventListeners() {
        const el = View.elements;

        el.themeToggleBtn.addEventListener('click', toggleTheme);
        el.logoutBtn.addEventListener('click', () => window.AuraAuth.logout());
        el.dismissStatusBtn.addEventListener('click', View.hideStatusBanner);
        el.importLocalBtn.addEventListener('click', handleImportLegacyTasks);
        el.dismissMigrationBtn.addEventListener('click', () => {
            Model.dismissMigration();
            View.hideMigrationBanner();
        });

        el.todoForm.addEventListener('submit', handleAddTodo);

        el.searchInput.addEventListener('input', (e) => {
            Model.state.search = e.target.value.trim();
            el.clearSearchBtn.classList.toggle('hidden', Model.state.search.length === 0);
            render();
        });

        el.clearSearchBtn.addEventListener('click', () => {
            el.searchInput.value = '';
            Model.state.search = '';
            el.clearSearchBtn.classList.add('hidden');
            render();
        });

        el.filterTabs.forEach((tab) => {
            tab.addEventListener('click', () => {
                el.filterTabs.forEach((t) => t.classList.remove('active'));
                tab.classList.add('active');
                Model.state.filter = tab.dataset.filter;
                render();
            });
        });

        el.sortSelect.addEventListener('change', (e) => {
            Model.state.sortBy = e.target.value;
            render();
        });

        el.clearAllBtn.addEventListener('click', handleClearCompleted);

        el.closeModalBtn.addEventListener('click', View.closeEditModal);
        el.cancelEditBtn.addEventListener('click', View.closeEditModal);
        el.editModal.addEventListener('click', (e) => {
            if (e.target === el.editModal) View.closeEditModal();
        });
        el.editForm.addEventListener('submit', handleSaveEdit);
    }

    async function initApp() {
        View.setThemeAttribute(Model.resolveTheme());
        View.displayCurrentDate();
        setupEventListeners();
        setupCategoryPills();

        Confetti.resizeCanvas();
        window.addEventListener('resize', Confetti.resizeCanvas);

        const authenticated = await window.AuraAuth.requireAuth();
        if (!authenticated) return;

        const claims = window.AuraAuth.getUserInfo();
        if (claims?.email) {
            View.setUserEmail(claims.email);
        }

        await loadTasksFromApi();
        checkLegacyMigration();
    }

    document.addEventListener('DOMContentLoaded', initApp);
})();
