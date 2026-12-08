import { Game } from './game';
import { GameLoop } from './engine/GameLoop';
import { InputManager } from './engine/InputManager';
import { Renderer } from './engine/Renderer';
import { SoundManager } from './systems/SoundManager';
import { VIEW_H, VIEW_W } from './maps/types';
import { ANNOUNCER_ID, createAnnouncer, initCanvasA11y } from './a11y';
import './style.css';

const SCALE = 3;

const canvas = document.querySelector<HTMLCanvasElement>('#game');
if (!canvas) throw new Error('#game canvas missing');
canvas.width = VIEW_W * SCALE;
canvas.height = VIEW_H * SCALE;
const ctx = canvas.getContext('2d');
if (!ctx) throw new Error('2D context unavailable');

initCanvasA11y(canvas, { label: 'Donkey Kong game board', instructionsId: 'game-instructions' });

const announcer = createAnnouncer(
  typeof document !== 'undefined' ? document.getElementById(ANNOUNCER_ID) : null
);

let game: Game;
const sound = new SoundManager();
game = new Game({
  onSfx: (name) => sound.play(name),
  onDeath: () => {
    if (game.lives > 0) announcer.announce(`Life lost. ${game.lives} left.`, 'assertive');
  },
  onStageClear: () => announcer.announce(`Stage clear. Score ${game.score.score}.`),
  onGameOver: () =>
    announcer.announce(
      `Game over. Final score ${game.score.score}. Press Space or Z to restart.`,
      'assertive'
    ),
});
const input = new InputManager();
const renderer = new Renderer(ctx);
renderer.setScale(SCALE);

// Start / restart on any action key while not playing.
window.addEventListener('keydown', (e) => {
  if (game.phase === 'gameOver' && (e.code === 'Space' || e.code === 'KeyZ')) {
    game.restart();
  }
});

input.attach();
game.input.left = false;

announcer.announce('Donkey Kong. Arrow keys move, Space or Z jumps. Reach Pauline!');

const loop = new GameLoop(
  (dt) => {
    Object.assign(game.input, input.state);
    game.update(dt);
  },
  () => renderer.draw(game),
);
loop.start();
