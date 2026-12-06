// In-process bus for ECLIPSE's own events (tickets, applications, events), so features like Automation Studio
// can react to them without the emitting module knowing who listens.
import { EventEmitter } from 'node:events';

export interface EclipseEvent {
  type: 'ticket_open' | 'ticket_close' | 'app_submitted' | 'event_register';
  gid: string; uid: string; key: string; channelId?: string;
  ticket?: { number: number; type: string; priority: string };
  event?: { n: number; title: string; going: number };
  app?: { id: number; pos: string };
}
export const bus = new EventEmitter();
/** Never throws into the caller: a listener's failure must not break ticket creation or registration. */
export function emitEclipse(e: EclipseEvent) { try { bus.emit('eclipse', e); } catch (err) { console.error('[bus]', e.type, err); } }
