import { useEffect, useRef } from 'react';

interface SkyLoungeCanvasProps {
  upgrades: string[];
  tint: string;
  resonance: number;
  streak: number;
}

interface Star {
  x: number;
  y: number;
  r: number;
  phase: number;
  speed: number;
}

interface RainDrop {
  x: number;
  y: number;
  len: number;
  speed: number;
}

/**
 * The upgradable midnight cafe. Everything is drawn on one Canvas 2D layer so
 * the lounge stays light while still reacting to the player's progress.
 */
export function SkyLoungeCanvas({ upgrades, tint, resonance, streak }: SkyLoungeCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const upgradesRef = useRef(upgrades);
  const tintRef = useRef(tint);
  const resonanceRef = useRef(resonance);
  const streakRef = useRef(streak);

  useEffect(() => {
    upgradesRef.current = upgrades;
  }, [upgrades]);

  useEffect(() => {
    tintRef.current = tint;
  }, [tint]);

  useEffect(() => {
    resonanceRef.current = resonance;
  }, [resonance]);

  useEffect(() => {
    streakRef.current = streak;
  }, [streak]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let raf = 0;
    const stars: Star[] = Array.from({ length: 90 }, (_, index) => ({
      x: (index * 97.13) % 1000,
      y: (index * 47.71) % 620,
      r: index % 9 === 0 ? 1.7 : index % 4 === 0 ? 1.15 : 0.7,
      phase: index * 1.7,
      speed: 0.4 + (index % 5) * 0.12,
    }));
    const drops: RainDrop[] = Array.from({ length: 46 }, (_, index) => ({
      x: (index * 83.7) % 1000,
      y: (index * 131.3) % 620,
      len: 8 + (index % 5) * 5,
      speed: 150 + (index % 7) * 34,
    }));

    const resize = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      const rect = wrap.getBoundingClientRect();
      width = Math.max(280, rect.width);
      height = Math.max(190, rect.height);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(wrap);

    let last = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const t = now / 1000;
      const has = (id: string) => upgradesRef.current.includes(id);
      ctx.clearRect(0, 0, width, height);

      // Window sky gradient
      const sky = ctx.createLinearGradient(0, 0, 0, height);
      sky.addColorStop(0, '#050b22');
      sky.addColorStop(0.52, '#0a1638');
      sky.addColorStop(0.8, '#12234e');
      sky.addColorStop(1, '#081126');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, width, height);

      // Aurora-ish tint following the tuned city
      const aurora = ctx.createRadialGradient(width * 0.72, height * 0.18, 10, width * 0.72, height * 0.18, width * 0.7);
      aurora.addColorStop(0, `${tintRef.current}33`);
      aurora.addColorStop(0.5, `${tintRef.current}14`);
      aurora.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = aurora;
      ctx.fillRect(0, 0, width, height);

      // Stars
      for (const star of stars) {
        const x = (star.x / 1000) * width;
        const y = (star.y / 620) * height * 0.78;
        const twinkle = 0.25 + 0.65 * (0.5 + 0.5 * Math.sin(t * star.speed + star.phase));
        ctx.globalAlpha = twinkle;
        ctx.fillStyle = star.r > 1.5 ? '#fcd34d' : '#e0f2fe';
        ctx.beginPath();
        ctx.arc(x, y, star.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Moon
      const moonX = width * 0.82;
      const moonY = height * 0.18;
      const moonGlow = ctx.createRadialGradient(moonX, moonY, 4, moonX, moonY, 54);
      moonGlow.addColorStop(0, 'rgba(226, 239, 255, 0.9)');
      moonGlow.addColorStop(0.35, 'rgba(186, 220, 255, 0.32)');
      moonGlow.addColorStop(1, 'rgba(186, 220, 255, 0)');
      ctx.fillStyle = moonGlow;
      ctx.beginPath();
      ctx.arc(moonX, moonY, 54, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#eaf4ff';
      ctx.beginPath();
      ctx.arc(moonX, moonY, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0a1638';
      ctx.beginPath();
      ctx.arc(moonX - 7, moonY - 4, 16, 0, Math.PI * 2);
      ctx.fill();

      // City skyline through the window
      ctx.save();
      ctx.fillStyle = 'rgba(4, 10, 26, 0.92)';
      const baseY = height * 0.7;
      let x = 0;
      let index = 0;
      while (x < width) {
        const buildingWidth = 18 + ((index * 23) % 34);
        const buildingHeight = 28 + ((index * 41) % 72) + (resonanceRef.current % 7);
        ctx.fillRect(x, baseY - buildingHeight, buildingWidth, buildingHeight + 4);
        ctx.fillStyle = tintRef.current;
        for (let row = 0; row < 3; row += 1) {
          for (let col = 0; col < 2; col += 1) {
            const lit = (index * 7 + row * 3 + col) % 5 === 0;
            if (!lit) continue;
            ctx.globalAlpha = 0.45 + 0.25 * Math.sin(t * 0.8 + index + row);
            ctx.fillRect(x + 5 + col * 9, baseY - buildingHeight + 8 + row * 11, 4, 5);
          }
        }
        ctx.globalAlpha = 1;
        ctx.fillStyle = 'rgba(4, 10, 26, 0.92)';
        x += buildingWidth + 5;
        index += 1;
      }
      ctx.restore();

      // Window frame
      ctx.strokeStyle = 'rgba(148, 190, 255, 0.22)';
      ctx.lineWidth = 6;
      ctx.strokeRect(8, 8, width - 16, height - 16);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(width * 0.34, 10);
      ctx.lineTo(width * 0.34, height * 0.72);
      ctx.moveTo(width * 0.67, 10);
      ctx.lineTo(width * 0.67, height * 0.72);
      ctx.stroke();

      // Rain streaks
      if (has('rain')) {
        ctx.strokeStyle = 'rgba(180, 220, 255, 0.28)';
        ctx.lineWidth = 1;
        for (const drop of drops) {
          drop.y += drop.speed * dt;
          if (drop.y > height * 0.78) {
            drop.y = -20;
            drop.x = (drop.x + 137) % width;
          }
          const dx = (drop.x / 1000) * width;
          ctx.beginPath();
          ctx.moveTo(dx, drop.y);
          ctx.lineTo(dx - 2, drop.y + drop.len);
          ctx.stroke();
        }
      }

      // Desk surface
      const deskY = height * 0.76;
      const desk = ctx.createLinearGradient(0, deskY, 0, height);
      desk.addColorStop(0, 'rgba(78, 46, 32, 0.96)');
      desk.addColorStop(1, 'rgba(38, 22, 18, 0.98)');
      ctx.fillStyle = desk;
      ctx.fillRect(0, deskY, width, height - deskY);
      const shine = ctx.createLinearGradient(0, deskY, width, deskY);
      shine.addColorStop(0, 'rgba(255, 210, 150, 0.06)');
      shine.addColorStop(0.5, 'rgba(255, 230, 190, 0.15)');
      shine.addColorStop(1, 'rgba(255, 210, 150, 0.04)');
      ctx.fillStyle = shine;
      ctx.fillRect(0, deskY, width, 3);

      // Desk lamp
      if (has('lamp')) {
        const lampX = width * 0.16;
        const lampY = deskY - 6;
        const glow = ctx.createRadialGradient(lampX + 16, lampY - 34, 2, lampX + 16, lampY - 34, 70);
        glow.addColorStop(0, 'rgba(255, 214, 140, 0.55)');
        glow.addColorStop(1, 'rgba(255, 214, 140, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(lampX + 16, lampY - 34, 70, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#c9a66b';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(lampX, lampY);
        ctx.lineTo(lampX, lampY - 34);
        ctx.lineTo(lampX + 12, lampY - 44);
        ctx.stroke();
        ctx.fillStyle = '#f6d08a';
        ctx.beginPath();
        ctx.moveTo(lampX - 2, lampY - 44);
        ctx.lineTo(lampX + 30, lampY - 48);
        ctx.lineTo(lampX + 24, lampY - 36);
        ctx.lineTo(lampX + 4, lampY - 34);
        ctx.closePath();
        ctx.fill();
      }

      // Espresso machine
      if (has('espresso')) {
        const machineX = width * 0.34;
        const machineY = deskY + 2;
        ctx.fillStyle = '#26334f';
        ctx.fillRect(machineX, machineY - 34, 46, 36);
        ctx.fillStyle = '#3e5277';
        ctx.fillRect(machineX + 4, machineY - 29, 38, 10);
        ctx.fillStyle = '#fcd34d';
        ctx.beginPath();
        ctx.arc(machineX + 34, machineY - 13, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#dbeafe';
        ctx.fillRect(machineX + 14, machineY - 8, 12, 7);
        // steam
        ctx.strokeStyle = 'rgba(230, 244, 255, 0.32)';
        ctx.lineWidth = 1.4;
        for (let s = 0; s < 3; s += 1) {
          ctx.beginPath();
          for (let p = 0; p < 7; p += 1) {
            const py = machineY - 44 - p * 5 - ((t * 9) % 5);
            const px = machineX + 20 + Math.sin(t * 2 + p * 0.7 + s) * (2 + s);
            if (p === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.stroke();
        }
      }

      // Vinyl player
      if (has('vinyl')) {
        const vinylX = width * 0.5;
        const vinylY = deskY + 8;
        ctx.fillStyle = '#111827';
        ctx.fillRect(vinylX, vinylY - 16, 58, 15);
        const spin = t * 1.8;
        ctx.save();
        ctx.translate(vinylX + 19, vinylY - 8);
        ctx.rotate(spin);
        ctx.fillStyle = '#0b0f1a';
        ctx.beginPath();
        ctx.arc(0, 0, 13, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.24)';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.arc(0, 0, 9, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = tintRef.current;
        ctx.beginPath();
        ctx.arc(0, 0, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(vinylX + 44, vinylY - 14);
        ctx.lineTo(vinylX + 33, vinylY - 4);
        ctx.stroke();
      }

      // Telescope
      if (has('telescope')) {
        const baseX = width * 0.66;
        const baseY = deskY + 4;
        const angle = -0.7 + Math.sin(t * 0.22) * 0.06;
        ctx.save();
        ctx.translate(baseX, baseY);
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 2;
        for (const offset of [-12, 0, 12]) {
          ctx.beginPath();
          ctx.moveTo(offset * 0.4, 0);
          ctx.lineTo(0, -26);
          ctx.stroke();
        }
        ctx.translate(0, -30);
        ctx.rotate(angle);
        const tube = ctx.createLinearGradient(-28, -5, 28, 5);
        tube.addColorStop(0, '#cbd5e1');
        tube.addColorStop(0.5, '#64748b');
        tube.addColorStop(1, '#e2e8f0');
        ctx.fillStyle = tube;
        ctx.fillRect(-30, -5, 60, 10);
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(28, -5, 7, 10);
        ctx.restore();
      }

      // Antenna
      if (has('antenna')) {
        const antennaX = width * 0.86;
        const antennaY = deskY - 4;
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(antennaX, antennaY);
        ctx.lineTo(antennaX, antennaY - 44);
        ctx.moveTo(antennaX - 10, antennaY - 44);
        ctx.lineTo(antennaX, antennaY - 30);
        ctx.lineTo(antennaX + 10, antennaY - 44);
        ctx.stroke();
        const pulse = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(t * 3.4));
        ctx.fillStyle = `rgba(252, 211, 77, ${pulse})`;
        ctx.beginPath();
        ctx.arc(antennaX, antennaY - 47, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = `rgba(125, 211, 252, ${0.18 * pulse})`;
        ctx.lineWidth = 1.2;
        for (let ring = 1; ring <= 3; ring += 1) {
          ctx.beginPath();
          ctx.arc(antennaX, antennaY - 47, 8 + ring * 9, -2.4, -0.7);
          ctx.stroke();
        }
      }

      // Microphone on the desk
      const micX = width * 0.76;
      const micY = deskY + 5;
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(micX, micY);
      ctx.lineTo(micX, micY - 12);
      ctx.stroke();
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.roundRect(micX - 5, micY - 28, 10, 16, 5);
      ctx.fill();
      ctx.fillStyle = tintRef.current;
      ctx.globalAlpha = 0.6 + 0.4 * (0.5 + 0.5 * Math.sin(t * 2.2));
      ctx.beginPath();
      ctx.arc(micX, micY - 20, 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;

      // Streak glow on the desk
      if (streakRef.current > 0) {
        const glow = ctx.createLinearGradient(0, deskY, 0, height);
        glow.addColorStop(0, `rgba(252, 211, 77, ${Math.min(0.16, streakRef.current * 0.015)})`);
        glow.addColorStop(1, 'rgba(252, 211, 77, 0)');
        ctx.fillStyle = glow;
        ctx.fillRect(0, deskY, width, height - deskY);
      }

      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, []);

  return (
    <div ref={wrapRef} className="ev-lounge-canvas" aria-hidden="true">
      <canvas ref={canvasRef} />
    </div>
  );
}
