(function () {
    const canvas = document.getElementById('confetti-canvas');
    const ctx = canvas ? canvas.getContext('2d') : null;

    let confettiParticles = [];
    let confettiAnimationId = null;

    function resizeCanvas() {
        if (!canvas) return;
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;
    }

    class ConfettiParticle {
        constructor(x, y) {
            this.x = x;
            this.y = y;
            this.size = Math.random() * 8 + 5;

            const angle = Math.random() * Math.PI * 2;
            const speed = Math.random() * 6 + 4;
            this.vx = Math.cos(angle) * speed;
            this.vy = Math.sin(angle) * speed - 2;

            this.color = `hsl(${Math.random() * 360}, 85%, 60%)`;
            this.rotation = Math.random() * Math.PI * 2;
            this.rotationSpeed = Math.random() * 0.2 - 0.1;
            this.gravity = 0.25;
            this.opacity = 1;
            this.fadeSpeed = Math.random() * 0.015 + 0.01;
        }

        update() {
            this.x += this.vx;
            this.y += this.vy;
            this.vy += this.gravity;
            this.rotation += this.rotationSpeed;
            this.opacity -= this.fadeSpeed;
        }

        draw() {
            ctx.save();
            ctx.translate(this.x, this.y);
            ctx.rotate(this.rotation);
            ctx.globalAlpha = this.opacity;
            ctx.fillStyle = this.color;

            if (Math.random() > 0.5) {
                ctx.fillRect(-this.size / 2, -this.size / 2, this.size, this.size);
            } else {
                ctx.beginPath();
                ctx.moveTo(0, -this.size / 2);
                ctx.lineTo(this.size / 2, this.size / 2);
                ctx.lineTo(-this.size / 2, this.size / 2);
                ctx.closePath();
                ctx.fill();
            }
            ctx.restore();
        }
    }

    function animateConfetti() {
        if (!canvas || !ctx) return;
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        confettiParticles = confettiParticles.filter((p) => p.opacity > 0);
        confettiParticles.forEach((p) => {
            p.update();
            p.draw();
        });

        if (confettiParticles.length > 0) {
            confettiAnimationId = requestAnimationFrame(animateConfetti);
        } else {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            confettiAnimationId = null;
        }
    }

    function trigger(x, y) {
        if (!canvas || !ctx) return;
        const particleCount = 45;
        for (let i = 0; i < particleCount; i++) {
            confettiParticles.push(new ConfettiParticle(x, y));
        }

        if (!confettiAnimationId) {
            animateConfetti();
        }
    }

    window.AuraConfettiView = {
        resizeCanvas,
        trigger
    };
})();
