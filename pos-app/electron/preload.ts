import { contextBridge, ipcRenderer } from 'electron';

const invoke = (channel: string, ...args: any[]) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('api', {
  auth: {
    login: (username: string, password: string) => invoke('auth:login', username, password),
  },
  users: {
    list: () => invoke('users:list'),
    create: (actorId: number, input: any) => invoke('users:create', actorId, input),
    setActive: (actorId: number, userId: number, active: boolean) => invoke('users:setActive', actorId, userId, active),
    resetPassword: (actorId: number, userId: number, newPassword: string) => invoke('users:resetPassword', actorId, userId, newPassword),
    delete: (actorId: number, userId: number) => invoke('users:delete', actorId, userId),
  },
  products: {
    getByBarcode: (sku: string) => invoke('products:getByBarcode', sku),
    search: (opts: any) => invoke('products:search', opts),
    get: (id: number) => invoke('products:get', id),
    create: (actorId: number, input: any) => invoke('products:create', actorId, input),
    update: (actorId: number, id: number, input: any) => invoke('products:update', actorId, id, input),
    delete: (actorId: number, id: number) => invoke('products:delete', actorId, id),
    changeSku: (actorId: number, productId: number, newSku: string, reason: string) => invoke('products:changeSku', actorId, productId, newSku, reason),
    skuHistory: (productId: number) => invoke('products:skuHistory', productId),
    priceHistory: (productId: number) => invoke('products:priceHistory', productId),
  },
  categories: {
    list: () => invoke('categories:list'),
    browse: (parentId: number | null) => invoke('categories:browse', parentId),
  },
  sales: {
    previewTotals: (lines: any, overallDiscountPct: number, actorId?: number, customerId?: number | null) =>
      invoke('sales:previewTotals', lines, overallDiscountPct, actorId, customerId),
    complete: (input: any) => invoke('sales:complete', input),
    suspend: (input: any) => invoke('sales:suspend', input),
    listSuspended: (registerId: number) => invoke('sales:listSuspended', registerId),
    resume: (saleId: number, actorId: number) => invoke('sales:resume', saleId, actorId),
    cancelSuspended: (saleId: number, actorId: number) => invoke('sales:cancelSuspended', saleId, actorId),
    get: (saleId: number) => invoke('sales:get', saleId),
    list: (opts: any) => invoke('sales:list', opts),
  },
  refunds: {
    create: (input: any) => invoke('refunds:create', input),
  },
  cash: {
    currentSession: (registerId: number) => invoke('cash:currentSession', registerId),
    openSession: (input: any) => invoke('cash:openSession', input),
    movement: (input: any) => invoke('cash:movement', input),
    expected: (sessionId: number) => invoke('cash:expected', sessionId),
    closeSession: (input: any) => invoke('cash:closeSession', input),
    sessionReport: (sessionId: number) => invoke('cash:sessionReport', sessionId),
  },
  registers: {
    list: () => invoke('registers:list'),
    create: (actorId: number, name: string) => invoke('registers:create', actorId, name),
  },
  inventory: {
    adjust: (input: any) => invoke('inventory:adjust', input),
    count: (input: any) => invoke('inventory:count', input),
    movements: (productId: number, limit?: number) => invoke('inventory:movements', productId, limit),
    lowStock: () => invoke('inventory:lowStock'),
    outOfStock: () => invoke('inventory:outOfStock'),
  },
  purchaseOrders: {
    list: (status?: string) => invoke('purchaseOrders:list', status),
    get: (id: number) => invoke('purchaseOrders:get', id),
    create: (actorId: number, input: any) => invoke('purchaseOrders:create', actorId, input),
    markOrdered: (actorId: number, poId: number) => invoke('purchaseOrders:markOrdered', actorId, poId),
    cancel: (actorId: number, poId: number) => invoke('purchaseOrders:cancel', actorId, poId),
    receive: (actorId: number, poId: number, lines: any[]) => invoke('purchaseOrders:receive', actorId, poId, lines),
  },
  suppliers: {
    list: () => invoke('suppliers:list'),
    products: (supplierId: number) => invoke('suppliers:products', supplierId),
    create: (actorId: number, input: any) => invoke('suppliers:create', actorId, input),
    update: (actorId: number, id: number, input: any) => invoke('suppliers:update', actorId, id, input),
    delete: (actorId: number, id: number) => invoke('suppliers:delete', actorId, id),
  },
  customers: {
    list: (query?: string) => invoke('customers:list', query),
    create: (input: any) => invoke('customers:create', input),
    update: (actorId: number, id: number, input: any) => invoke('customers:update', actorId, id, input),
    history: (customerId: number) => invoke('customers:history', customerId),
  },
  reports: {
    salesSummary: (from: string, to: string) => invoke('reports:salesSummary', from, to),
    byProduct: (from: string, to: string, limit?: number) => invoke('reports:byProduct', from, to, limit),
    byCategory: (from: string, to: string) => invoke('reports:byCategory', from, to),
    byHour: (from: string, to: string) => invoke('reports:byHour', from, to),
    byDay: (from: string, to: string) => invoke('reports:byDay', from, to),
    stockValue: () => invoke('reports:stockValue'),
    auditLog: (limit?: number, actorId?: number) => invoke('reports:auditLog', limit, actorId),
  },
  promotions: {
    listActive: () => invoke('promotions:listActive'),
    list: () => invoke('promotions:list'),
    create: (actorId: number, input: any) => invoke('promotions:create', actorId, input),
    update: (actorId: number, id: number, input: any) => invoke('promotions:update', actorId, id, input),
    delete: (actorId: number, id: number) => invoke('promotions:delete', actorId, id),
  },
  settings: {
    get: () => invoke('settings:get'),
    set: (actorId: number, key: string, value: string) => invoke('settings:set', actorId, key, value),
  },
  backup: {
    create: (actorId: number, destPath: string) => invoke('backup:create', actorId, destPath),
    restore: (actorId: number, sourcePath: string) => invoke('backup:restore', actorId, sourcePath),
  },
  dialogs: {
    pickSavePath: (actorId: number, defaultName: string) => invoke('dialog:pickSavePath', actorId, defaultName),
    pickOpenPath: (actorId: number, extensions: string[]) => invoke('dialog:pickOpenPath', actorId, extensions),
  },
  import: {
    preview: (actorId: number, filePath: string) => invoke('import:preview', actorId, filePath),
    commit: (actorId: number, input: any) => invoke('import:commit', actorId, input),
    history: (actorId: number, limit?: number) => invoke('import:history', actorId, limit),
  },
  print: {
    receipt: (html: string) => invoke('print:receipt', html),
  },
});
