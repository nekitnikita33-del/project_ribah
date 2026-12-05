import * as THREE from 'three';
import { getTerrainHeight } from './world.js';

export class FirstPersonControls {
  constructor(camera) {
    this.camera = camera;

    // Стартовая позиция игрока: на льду у начала метки 220м, взгляд на север (-Z)
    this.position = new THREE.Vector3(0, 1.72, 0);
    this.eyeHeight = 1.72;
    this.yaw = 0;
    this.pitch = 0;

    // Вектор движения от джойстика (-1..1)
    this.moveInput = { x: 0, y: 0 };
    this.keys = {};

    // Покачивание камеры при шаге
    this.walkTimer = 0;

    // Мультитач ID для независимой работы джойстика и обзора
    this.joyTouchId = null;
    this.lookTouchId = null;
    this.lastLookX = 0;
    this.lastLookY = 0;
    this.isMouseDragging = false;

    this.joyZone = document.getElementById('joystick-zone');
    this.joyBase = document.getElementById('joystick-base');
    this.joyStick = document.getElementById('joystick-stick');
    this.lookZone = document.getElementById('look-zone');

    this._initEvents();
  }

  _initEvents() {
    // --- Сенсорный джойстик ---
    this.joyZone.addEventListener('touchstart', (e) => {
      e.preventDefault();
      for (const touch of e.changedTouches) {
        if (this.joyTouchId === null) {
          this.joyTouchId = touch.identifier;
          this._updateJoystick(touch.clientX, touch.clientY);
        }
      }
    }, { passive: false });

    this.joyZone.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const touch of e.changedTouches) {
        if (touch.identifier === this.joyTouchId) {
          this._updateJoystick(touch.clientX, touch.clientY);
        }
      }
    }, { passive: false });

    const resetJoystick = (e) => {
      for (const touch of e.changedTouches) {
        if (touch.identifier === this.joyTouchId) {
          this.joyTouchId = null;
          this.moveInput.x = 0;
          this.moveInput.y = 0;
          this.joyStick.style.transform = 'translate(0px, 0px)';
        }
      }
    };
    this.joyZone.addEventListener('touchend', resetJoystick);
    this.joyZone.addEventListener('touchcancel', resetJoystick);

    // --- Сенсорный обзор пальцем ---
    this.lookZone.addEventListener('touchstart', (e) => {
      e.preventDefault();
      for (const touch of e.changedTouches) {
        if (this.lookTouchId === null) {
          this.lookTouchId = touch.identifier;
          this.lastLookX = touch.clientX;
          this.lastLookY = touch.clientY;
        }
      }
    }, { passive: false });

    this.lookZone.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const touch of e.changedTouches) {
        if (touch.identifier === this.lookTouchId) {
          const dx = touch.clientX - this.lastLookX;
          const dy = touch.clientY - this.lastLookY;
          this.lastLookX = touch.clientX;
          this.lastLookY = touch.clientY;

          const sensitivity = 0.0042;
          this.yaw -= dx * sensitivity;
          this.pitch -= dy * sensitivity;
          this.pitch = Math.max(-Math.PI / 2.3, Math.min(Math.PI / 2.3, this.pitch));
        }
      }
    }, { passive: false });

    const resetLook = (e) => {
      for (const touch of e.changedTouches) {
        if (touch.identifier === this.lookTouchId) {
          this.lookTouchId = null;
        }
      }
    };
    this.lookZone.addEventListener('touchend', resetLook);
    this.lookZone.addEventListener('touchcancel', resetLook);

    // --- Поддержка мыши и клавиатуры для теста на ПК ---
    this.lookZone.addEventListener('mousedown', (e) => {
      this.isMouseDragging = true;
      this.lastLookX = e.clientX;
      this.lastLookY = e.clientY;
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.isMouseDragging) return;
      const dx = e.clientX - this.lastLookX;
      const dy = e.clientY - this.lastLookY;
      this.lastLookX = e.clientX;
      this.lastLookY = e.clientY;

      this.yaw -= dx * 0.0035;
      this.pitch -= dy * 0.0035;
      this.pitch = Math.max(-Math.PI / 2.3, Math.min(Math.PI / 2.3, this.pitch));
    });

    window.addEventListener('mouseup', () => {
      this.isMouseDragging = false;
    });

    window.addEventListener('keydown', (e) => { this.keys[e.code] = true; });
    window.addEventListener('keyup', (e) => { this.keys[e.code] = false; });
  }

  _updateJoystick(clientX, clientY) {
    const rect = this.joyBase.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const maxRadius = rect.width * 0.42;

    let dx = clientX - centerX;
    let dy = clientY - centerY;
    const dist = Math.hypot(dx, dy);

    if (dist > maxRadius) {
      dx = (dx / dist) * maxRadius;
      dy = (dy / dist) * maxRadius;
    }

    this.joyStick.style.transform = `translate(${dx}px, ${dy}px)`;
    this.moveInput.x = dx / maxRadius;
    this.moveInput.y = -dy / maxRadius; // вверх по джойстику = вперёд
  }

  update(dt) {
    // Объединяем ввод с джойстика и клавиатуры
    let forward = this.moveInput.y;
    let strafe = this.moveInput.x;

    if (this.keys['KeyW'] || this.keys['ArrowUp']) forward += 1;
    if (this.keys['KeyS'] || this.keys['ArrowDown']) forward -= 1;
    if (this.keys['KeyD'] || this.keys['ArrowRight']) strafe += 1;
    if (this.keys['KeyA'] || this.keys['ArrowLeft']) strafe -= 1;

    const len = Math.hypot(forward, strafe);
    if (len > 1) {
      forward /= len;
      strafe /= len;
    }

    const walkSpeed = 4.6; // м/с по зимнему снегу и льду
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);

    // Вектор вперёд (-sinY, -cosY) и вправо (cosY, -sinY)
    const moveX = (-sinY * forward + cosY * strafe) * walkSpeed * dt;
    const moveZ = (-cosY * forward - sinY * strafe) * walkSpeed * dt;

    const nextX = this.position.x + moveX;
    const nextZ = this.position.z + moveZ;

    // Проверка уклона: не даём взбираться на отвесные стены гор, но пускаем на пологие берега
    const currentGround = getTerrainHeight(this.position.x, this.position.z);
    const nextGround = getTerrainHeight(nextX, nextZ);
    const stepDist = Math.hypot(moveX, moveZ);
    const slope = stepDist > 0.0001 ? (nextGround - currentGround) / stepDist : 0;

    // Границы локации (включая границу справа на месте крестика X)
    const withinBounds =
      nextX > -120 &&
      nextX < 130 &&
      nextZ > -330 &&
      nextZ < 65;

    if (withinBounds && slope < 0.68) {
      this.position.x = nextX;
      this.position.z = nextZ;
    }

    // Плавное следование за рельефом льда и берега + лёгкое покачивание при ходьбе
    const groundY = getTerrainHeight(this.position.x, this.position.z);
    if (len > 0.08) {
      this.walkTimer += dt * 8.5 * len;
    } else {
      this.walkTimer = 0;
    }
    const headBob = Math.sin(this.walkTimer) * 0.035;
    const targetY = groundY + this.eyeHeight + headBob;
    this.position.y += (targetY - this.position.y) * Math.min(1, dt * 14);

    // Применяем позицию и поворот камеры
    this.camera.position.copy(this.position);
    const euler = new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ');
    this.camera.quaternion.setFromEuler(euler);
  }
}