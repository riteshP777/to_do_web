(function () {
    const elements = {
        todoForm: document.getElementById('todo-form'),
        todoInput: document.getElementById('todo-input'),
        categoryPillsContainer: document.getElementById('category-pills'),
        prioritySelect: document.getElementById('priority-select'),
        dueDateInput: document.getElementById('due-date-input'),
        searchInput: document.getElementById('search-input'),
        clearSearchBtn: document.getElementById('clear-search-btn'),
        filterTabs: document.querySelectorAll('.filter-tab'),
        sortSelect: document.getElementById('sort-select'),
        todoList: document.getElementById('todo-list'),
        emptyState: document.getElementById('empty-state'),
        currentDateText: document.getElementById('date-text'),
        themeToggleBtn: document.getElementById('theme-toggle-btn'),
        userBadge: document.getElementById('user-badge'),
        userEmailText: document.getElementById('user-email'),
        logoutBtn: document.getElementById('logout-btn'),
        statusBanner: document.getElementById('status-banner'),
        statusBannerText: document.getElementById('status-banner-text'),
        dismissStatusBtn: document.getElementById('dismiss-status-btn'),
        migrationBanner: document.getElementById('migration-banner'),
        migrationBannerText: document.getElementById('migration-banner-text'),
        importLocalBtn: document.getElementById('import-local-btn'),
        dismissMigrationBtn: document.getElementById('dismiss-migration-btn'),
        loadingState: document.getElementById('loading-state'),
        progressPercentText: document.getElementById('progress-percent'),
        progressRing: document.getElementById('progress-ring-circle'),
        progressComment: document.getElementById('progress-comment'),
        pendingCountText: document.getElementById('pending-count'),
        completedCountText: document.getElementById('completed-count'),
        starredCountText: document.getElementById('starred-count'),
        clearAllBtn: document.getElementById('clear-all-btn'),
        editModal: document.getElementById('edit-modal'),
        editForm: document.getElementById('edit-form'),
        editTodoIdInput: document.getElementById('edit-todo-id'),
        editTitleInput: document.getElementById('edit-title'),
        modalCategoryPills: document.getElementById('modal-category-pills'),
        editPrioritySelect: document.getElementById('edit-priority'),
        editDueDateInput: document.getElementById('edit-due-date'),
        closeModalBtn: document.getElementById('close-modal-btn'),
        cancelEditBtn: document.getElementById('cancel-edit-btn')
    };

    function hexToRgb(hex) {
        let c = hex.substring(1);
        if (c.length === 3) {
            c = c[0] + c[0] + c[1] + c[1] + c[2] + c[2];
        }
        const num = parseInt(c, 16);
        return `${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}`;
    }

    function formatTodoDate(dateObj) {
        const now = new Date();
        const diffTime = dateObj - now;
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

        const dateOptions = { month: 'short', day: 'numeric' };
        const timeOptions = { hour: '2-digit', minute: '2-digit' };

        const timeStr = dateObj.toLocaleTimeString('en-US', timeOptions);
        const dateStr = dateObj.toLocaleDateString('en-US', dateOptions);

        if (dateObj.toDateString() === now.toDateString()) {
            return `Today at ${timeStr}`;
        }
        if (diffDays === 1) {
            return `Tomorrow at ${timeStr}`;
        }
        if (diffDays === -1) {
            return `Yesterday at ${timeStr}`;
        }
        return `${dateStr}, ${timeStr}`;
    }

    function createTodoItemNode(todo, index, categories, handlers) {
        const catData = categories[todo.category] || categories.personal;

        const item = document.createElement('div');
        item.className = `todo-item ${todo.completed ? 'completed' : ''}`;
        item.dataset.id = todo.id;
        item.style.setProperty('--todo-color', catData.color);
        item.style.setProperty('--todo-gradient-end', catData.gradientEnd);
        item.style.animationDelay = `${index * 0.05}s`;

        const leftDiv = document.createElement('div');
        leftDiv.className = 'todo-left';

        const checkboxLabel = document.createElement('label');
        checkboxLabel.className = 'checkbox-container';

        const inputCheckbox = document.createElement('input');
        inputCheckbox.type = 'checkbox';
        inputCheckbox.checked = todo.completed;
        inputCheckbox.addEventListener('change', () => handlers.onToggleComplete(todo.id, inputCheckbox));

        const checkmarkSpan = document.createElement('span');
        checkmarkSpan.className = 'checkmark';

        checkboxLabel.appendChild(inputCheckbox);
        checkboxLabel.appendChild(checkmarkSpan);
        leftDiv.appendChild(checkboxLabel);

        const bodyDiv = document.createElement('div');
        bodyDiv.className = 'todo-body';

        const titleSpan = document.createElement('span');
        titleSpan.className = 'todo-title';
        titleSpan.textContent = todo.title;
        titleSpan.title = 'Double click to edit';
        titleSpan.addEventListener('dblclick', () => handlers.onEdit(todo));

        const metaDiv = document.createElement('div');
        metaDiv.className = 'todo-meta';

        const catBadge = document.createElement('span');
        catBadge.className = 'todo-badge category-badge';
        catBadge.style.setProperty('--badge-bg', `rgba(${hexToRgb(catData.color)}, 0.08)`);
        catBadge.style.setProperty('--badge-color', catData.color);
        catBadge.innerHTML = `<span class="pill-dot" style="--pill-color: ${catData.color}"></span>${catData.name}`;
        metaDiv.appendChild(catBadge);

        let priorityColor = 'var(--text-secondary)';
        let priorityBg = 'rgba(255, 255, 255, 0.03)';
        if (todo.priority === 'high') {
            priorityColor = 'var(--color-red)';
            priorityBg = 'rgba(244, 63, 94, 0.08)';
        } else if (todo.priority === 'medium') {
            priorityColor = 'var(--color-amber)';
            priorityBg = 'rgba(245, 158, 11, 0.08)';
        }

        const prioBadge = document.createElement('span');
        prioBadge.className = 'todo-badge priority-badge';
        prioBadge.style.setProperty('--priority-bg', priorityBg);
        prioBadge.style.setProperty('--priority-color', priorityColor);
        prioBadge.textContent = todo.priority;
        metaDiv.appendChild(prioBadge);

        if (todo.dueDate) {
            const dateBadge = document.createElement('span');
            dateBadge.className = 'todo-badge date-badge';

            const dateObj = new Date(todo.dueDate);
            const formattedDate = formatTodoDate(dateObj);
            const now = new Date();
            const isOverdue = dateObj < now && !todo.completed;
            const isDueToday = dateObj.toDateString() === now.toDateString() && !todo.completed;

            if (isOverdue) {
                dateBadge.classList.add('overdue');
                dateBadge.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> Overdue: ${formattedDate}`;
            } else if (isDueToday) {
                dateBadge.classList.add('due-today');
                dateBadge.innerHTML = `<i class="fa-solid fa-hourglass-half"></i> Due Today: ${formattedDate}`;
            } else {
                dateBadge.innerHTML = `<i class="fa-regular fa-clock"></i> ${formattedDate}`;
            }

            metaDiv.appendChild(dateBadge);
        }

        bodyDiv.appendChild(titleSpan);
        bodyDiv.appendChild(metaDiv);
        leftDiv.appendChild(bodyDiv);
        item.appendChild(leftDiv);

        const actionsDiv = document.createElement('div');
        actionsDiv.className = 'todo-actions';

        const starBtn = document.createElement('button');
        starBtn.type = 'button';
        starBtn.className = `action-btn star-btn ${todo.starred ? 'active' : ''}`;
        starBtn.ariaLabel = 'Pin task';
        starBtn.innerHTML = todo.starred ? '<i class="fa-solid fa-star"></i>' : '<i class="fa-regular fa-star"></i>';
        starBtn.addEventListener('click', () => handlers.onToggleStar(todo.id));
        actionsDiv.appendChild(starBtn);

        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'action-btn edit-btn';
        editBtn.ariaLabel = 'Edit task';
        editBtn.innerHTML = '<i class="fa-regular fa-pen-to-square"></i>';
        editBtn.addEventListener('click', () => handlers.onEdit(todo));
        actionsDiv.appendChild(editBtn);

        const deleteBtn = document.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.className = 'action-btn delete-btn';
        deleteBtn.ariaLabel = 'Delete task';
        deleteBtn.innerHTML = '<i class="fa-regular fa-trash-can"></i>';
        deleteBtn.addEventListener('click', () => handlers.onDelete(todo.id, item));
        actionsDiv.appendChild(deleteBtn);

        item.appendChild(actionsDiv);
        return item;
    }

    function renderTasks(todos, categories, handlers) {
        elements.todoList.innerHTML = '';

        if (todos.length === 0) {
            elements.emptyState.classList.remove('hidden');
            elements.todoList.style.display = 'none';
            return;
        }

        elements.emptyState.classList.add('hidden');
        elements.todoList.style.display = 'flex';

        todos.forEach((todo, idx) => {
            const item = createTodoItemNode(todo, idx, categories, handlers);
            elements.todoList.appendChild(item);
        });
    }

    function updateDashboardStats({ total, completed, pending, starred, percent }) {
        elements.pendingCountText.textContent = pending;
        elements.completedCountText.textContent = completed;
        elements.starredCountText.textContent = starred;
        elements.progressPercentText.textContent = `${percent}%`;

        const circumference = 2 * Math.PI * 34;
        elements.progressRing.style.strokeDasharray = `${circumference} ${circumference}`;
        elements.progressRing.style.strokeDashoffset = circumference - (percent / 100) * circumference;

        let comment = 'Ready to crush some goals?';
        if (percent === 100 && total > 0) {
            comment = 'All caught up! You are awesome! 🎉';
        } else if (percent >= 70) {
            comment = 'Almost there! Keep pushing!';
        } else if (percent >= 40) {
            comment = 'You are doing great!';
        } else if (percent > 0) {
            comment = 'Off to a good start!';
        }
        elements.progressComment.textContent = comment;
    }

    function displayCurrentDate() {
        const options = { weekday: 'long', month: 'short', day: 'numeric' };
        elements.currentDateText.textContent = new Date().toLocaleDateString('en-US', options);
    }

    function setUserEmail(email) {
        if (email && elements.userBadge && elements.userEmailText) {
            elements.userEmailText.textContent = email;
            elements.userBadge.classList.remove('hidden');
        }
    }

    function setThemeAttribute(theme) {
        document.documentElement.setAttribute('data-theme', theme);
    }

    function setLoading(isLoading) {
        if (isLoading) {
            elements.loadingState.classList.remove('hidden');
            elements.emptyState.classList.add('hidden');
            elements.todoList.style.display = 'none';
        } else {
            elements.loadingState.classList.add('hidden');
        }
    }

    function showStatusBanner(message) {
        elements.statusBannerText.textContent = message;
        elements.statusBanner.classList.remove('hidden');
    }

    function hideStatusBanner() {
        elements.statusBanner.classList.add('hidden');
        elements.statusBannerText.textContent = '';
    }

    function showMigrationBanner(count) {
        elements.migrationBannerText.textContent = `Found ${count} task(s) saved in this browser. Import them to your cloud account?`;
        elements.migrationBanner.classList.remove('hidden');
    }

    function hideMigrationBanner() {
        elements.migrationBanner.classList.add('hidden');
    }

    function setMigrationImporting(isImporting) {
        elements.importLocalBtn.disabled = isImporting;
        elements.importLocalBtn.textContent = isImporting ? 'Importing...' : 'Import Tasks';
    }

    function resetCreateForm() {
        elements.todoForm.reset();
        const pills = elements.categoryPillsContainer.querySelectorAll('.pill');
        pills.forEach((p) => {
            p.classList.toggle('active', p.dataset.category === 'personal');
        });
    }

    function renderModalCategoryPills(categories, selectedCat, onSelect) {
        elements.modalCategoryPills.innerHTML = '';
        Object.keys(categories).forEach((key) => {
            const cat = categories[key];
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `pill ${key === selectedCat ? 'active' : ''}`;
            btn.dataset.category = key;
            btn.style.setProperty('--pill-color', cat.color);
            btn.innerHTML = `<span class="pill-dot"></span>${cat.name}`;

            btn.addEventListener('click', () => {
                elements.modalCategoryPills.querySelectorAll('.pill').forEach((p) => p.classList.remove('active'));
                btn.classList.add('active');
                onSelect(key);
            });

            elements.modalCategoryPills.appendChild(btn);
        });
    }

    function openEditModal(todo, categories, onCategorySelect) {
        elements.editTodoIdInput.value = todo.id;
        elements.editTitleInput.value = todo.title;
        elements.editPrioritySelect.value = todo.priority;
        elements.editDueDateInput.value = todo.dueDate || '';
        renderModalCategoryPills(categories, todo.category, onCategorySelect);
        elements.editModal.classList.add('active');
    }

    function closeEditModal() {
        elements.editModal.classList.remove('active');
    }

    window.AuraTodoView = {
        elements,
        renderTasks,
        updateDashboardStats,
        displayCurrentDate,
        setUserEmail,
        setThemeAttribute,
        setLoading,
        showStatusBanner,
        hideStatusBanner,
        showMigrationBanner,
        hideMigrationBanner,
        setMigrationImporting,
        resetCreateForm,
        openEditModal,
        closeEditModal
    };
})();
