import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { defer, firstValueFrom } from 'rxjs';

export interface TableView { id: string; seats: number; activeOrderId: string | null; status: string | null; }
export interface MenuItem { code: string; name: string; price: number; }
export interface InventoryItem { sku: string; name: string; quantityOnHand: number; quantityReserved: number; }
export interface OrderLine { menuCode: string; name: string; quantity: number; unitPrice: number; lineTotal: number; }
export interface OrderView { id: string; tableId: string; guests: number; status: string; lines: OrderLine[]; total: number; openedAtUtc: string; }
export interface OperationsView {
  profile: { name: string; minSeats: number; maxSeats: number };
  tables: TableView[];
  menu: MenuItem[];
  inventory: InventoryItem[];
  openOrders: OrderView[];
  summary: { configuredSeats: number; servedGuests: number; ordersClosed: number; revenue: number };
}

@Injectable({ providedIn: 'root' })
export class OperationsApi {
  private readonly http = inject(HttpClient);
  private readonly key = 'hudro-offline-v1';
  private state: { snapshot: OperationsView | null; drafts: OrderView[] } = this.restore();
  offline = !navigator.onLine;
  syncError = '';
  get pending() { return this.state.drafts.length; }
  discardDrafts() { this.save({ ...this.state, drafts: [] }); this.syncError = ''; }
  private restore(): { snapshot: OperationsView | null; drafts: OrderView[] } {
    const saved = localStorage.getItem(this.key);
    return saved ? JSON.parse(saved) : { snapshot: null, drafts: [] };
  }
  private save(next: typeof this.state) {
    localStorage.setItem(this.key, JSON.stringify(next));
    this.state = next;
  }
  getOperations() { return defer(async () => {
    this.syncError = '';
    try {
      for (const draft of this.state.drafts) {
        await firstValueFrom(this.http.post('/api/offline-orders', {
          id: draft.id, tableId: draft.tableId, guests: draft.guests,
          items: draft.lines.map(line => ({ menuCode: line.menuCode, quantity: line.quantity }))
        }));
      }
      const snapshot = await firstValueFrom(this.http.get<OperationsView>('/api/operations'));
      this.save({ snapshot, drafts: [] });
      this.offline = false;
    } catch (error) {
      const response = error as { status?: number; error?: { error?: string } };
      this.offline = response.status === 0 || !navigator.onLine;
      if (!this.offline) this.syncError = response.error?.error ?? 'Sync failed. Drafts retained; retry refresh.';
      if (!this.state.snapshot) throw error;
    }
    const view = structuredClone(this.state.snapshot!);
    for (const draft of this.state.drafts) {
      view.openOrders = view.openOrders.filter(order => order.id !== draft.id);
      view.openOrders.push(structuredClone(draft));
      const table = view.tables.find(table => table.id === draft.tableId);
      if (table) { table.activeOrderId = draft.id; table.status = draft.status; }
    }
    return view;
  }); }
  createOrder(tableId: string, guests: number) { return defer(async () => {
    const table = this.state.snapshot?.tables.find(table => table.id === tableId);
    if (!table || table.activeOrderId || this.state.drafts.some(draft => draft.tableId === tableId) || guests > table.seats)
      throw new Error('Table unavailable or guest count exceeds seats.');
    const draft: OrderView = { id: crypto.randomUUID(), tableId, guests, status: 'Draft', lines: [], total: 0, openedAtUtc: new Date().toISOString() };
    this.save({ ...this.state, drafts: [...this.state.drafts, draft] });
  }); }
  changeItem(orderId: string, menuCode: string, quantity: number, remove: boolean) {
    if (this.state.drafts.some(draft => draft.id === orderId)) return defer(async () => {
      const drafts = structuredClone(this.state.drafts);
      const draft = drafts.find(draft => draft.id === orderId)!;
      const item = this.state.snapshot?.menu.find(item => item.code === menuCode);
      if (!item) throw new Error('Unknown menu item.');
      let line = draft.lines.find(line => line.menuCode === menuCode);
      if (remove && (!line || line.quantity < quantity)) throw new Error('Cannot remove more items than ordered.');
      if (!line) { line = { menuCode, name: item.name, quantity: 0, unitPrice: item.price, lineTotal: 0 }; draft.lines.push(line); }
      line.quantity += remove ? -quantity : quantity;
      line.lineTotal = line.quantity * line.unitPrice;
      draft.lines = draft.lines.filter(line => line.quantity > 0);
      draft.total = draft.lines.reduce((total, line) => total + line.lineTotal, 0);
      this.save({ ...this.state, drafts });
    });
    if (this.offline) return defer(() => { throw new Error('Existing server orders require a connection. Create a local draft to work offline.'); });
    return this.http.post(`/api/orders/${orderId}/items${remove ? '/remove' : ''}`, { menuCode, quantity });
  }
  advance(orderId: string, action: string, method: string) {
    if (this.offline || this.state.drafts.some(draft => draft.id === orderId))
      return defer(() => { throw new Error('Reconnect and synchronize this draft before kitchen actions or payment.'); });
    return this.http.post(`/api/orders/${orderId}/${action}`, action === 'checkout' ? { method } : {});
  }
}
