import { EventEmitter } from 'node:events';

/** Supported omnichannel inbox channels. */
export type InboxChannel = 'whatsapp' | 'instagram' | 'facebook' | 'email';

/** Real-time message event emitted to organization-scoped SSE subscribers. */
export interface InboxMessageEvent {
  organizationId: number;
  channel: InboxChannel;
  conversationId: number;
  messageId?: number;
  direction: 'inbound' | 'outbound';
  preview: string;
  senderName?: string | null;
  timestamp: string;
  metadata?: Record<string, unknown>;
}

/** Typed EventEmitter distributing tenant-scoped inbox message events. */
export class InboxEventBus extends EventEmitter {
  constructor() {
    super();
    this.setMaxListeners(200);
  }

  /** Emits an inbox message event scoped to an organization. */
  emitMessage(event: InboxMessageEvent): boolean {
    return this.emit('message', event);
  }

  /** Subscribes to inbox message events. */
  onMessage(listener: (event: InboxMessageEvent) => void): this {
    return this.on('message', listener);
  }

  /** Unsubscribes a listener from inbox message events. */
  offMessage(listener: (event: InboxMessageEvent) => void): this {
    return this.off('message', listener);
  }
}

/** Singleton event bus connecting outbound replies and inbound webhooks to SSE clients. */
export const inboxEvents = new InboxEventBus();
