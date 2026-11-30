import { EventEmitter } from 'node:events';

const emitter = new EventEmitter();
emitter.setMaxListeners(0);

/**
 * Minimal server-side realtime fan-out. Events carry `userIds` so each caller
 * only receives what it is allowed to see. Production can swap this for push
 * notifications / WebSocket fan-out without changing the callers.
 */
export function publish(event) {
  const payload = { ...event, at: new Date().toISOString() };
  emitter.emit('delivery-event', payload);
}

export function subscribe(userId, handler) {
  const listener = (event) => {
    if ((event.userIds || []).includes(userId)) handler(event);
  };
  emitter.on('delivery-event', listener);
  return () => emitter.off('delivery-event', listener);
}
