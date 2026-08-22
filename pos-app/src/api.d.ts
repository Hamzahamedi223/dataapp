export {};

declare global {
  interface Window {
    api: {
      auth: { login: (username: string, password: string) => Promise<any> };
      users: {
        list: () => Promise<any[]>;
        create: (actorId: number, input: any) => Promise<any>;
        setActive: (actorId: number, userId: number, active: boolean) => Promise<void>;
        resetPassword: (actorId: number, userId: number, newPassword: string) => Promise<void>;
        delete: (actorId: number, userId: number) => Promise<void>;
      };
      products: {
        getByBarcode: (sku: string) => Promise<any>;
        search: (opts: any) => Promise<{ rows: any[]; total: number }>;
        get: (id: number) => Promise<any>;
        create: (actorId: number, input: any) => Promise<any>;
        update: (actorId: number, id: number, input: any) => Promise<void>;
        delete: (actorId: number, id: number) => Promise<void>;
        changeSku: (actorId: number, productId: number, newSku: string, reason: string) => Promise<{ sku: string }>;
        skuHistory: (productId: number) => Promise<any[]>;
        priceHistory: (productId: number) => Promise<any[]>;
      };
      categories: {
        list: () => Promise<any[]>;
        browse: (parentId: number | null) => Promise<{ id: number; name: string; product_count: number; child_count: number; display_image_url: string | null }[]>;
      };
      sales: {
        previewTotals: (lines: any[], overallDiscountPct: number, actorId?: number, customerId?: number | null) => Promise<any>;
        complete: (input: any) => Promise<any>;
        suspend: (input: any) => Promise<any>;
        listSuspended: (registerId: number) => Promise<any[]>;
        resume: (saleId: number, actorId: number) => Promise<any[]>;
        cancelSuspended: (saleId: number, actorId: number) => Promise<void>;
        get: (saleId: number) => Promise<any>;
        list: (opts: any) => Promise<any[]>;
      };
      refunds: { create: (input: any) => Promise<any> };
      cash: {
        currentSession: (registerId: number) => Promise<any>;
        openSession: (input: any) => Promise<any>;
        movement: (input: any) => Promise<any>;
        expected: (sessionId: number) => Promise<number>;
        closeSession: (input: any) => Promise<any>;
        sessionReport: (sessionId: number) => Promise<any>;
      };
      registers: { list: () => Promise<any[]>; create: (actorId: number, name: string) => Promise<any> };
      inventory: {
        adjust: (input: any) => Promise<any>;
        count: (input: any) => Promise<any>;
        movements: (productId: number, limit?: number) => Promise<any[]>;
        lowStock: () => Promise<any[]>;
        outOfStock: () => Promise<any[]>;
      };
      purchaseOrders: {
        list: (status?: string) => Promise<any[]>;
        get: (id: number) => Promise<{ po: any; lines: any[] }>;
        create: (actorId: number, input: { supplier_id: number; notes?: string; lines: { product_id: number; qty_ordered: number; unit_cost: number }[] }) => Promise<{ id: number; po_number: string }>;
        markOrdered: (actorId: number, poId: number) => Promise<void>;
        cancel: (actorId: number, poId: number) => Promise<void>;
        receive: (actorId: number, poId: number, lines: { line_id: number; qty_received: number; unit_cost?: number }[]) => Promise<{ status: string }>;
      };
      suppliers: {
        list: () => Promise<any[]>;
        products: (supplierId: number) => Promise<any[]>;
        create: (actorId: number, input: any) => Promise<any>;
        update: (actorId: number, id: number, input: any) => Promise<void>;
        delete: (actorId: number, id: number) => Promise<void>;
      };
      customers: {
        list: (query?: string) => Promise<any[]>;
        create: (input: any) => Promise<any>;
        update: (actorId: number, id: number, input: any) => Promise<void>;
        history: (customerId: number) => Promise<any[]>;
      };
      reports: {
        salesSummary: (from: string, to: string) => Promise<any>;
        byProduct: (from: string, to: string, limit?: number) => Promise<any[]>;
        byCategory: (from: string, to: string) => Promise<any[]>;
        byHour: (from: string, to: string) => Promise<any[]>;
        byDay: (from: string, to: string) => Promise<any[]>;
        stockValue: () => Promise<any>;
        auditLog: (limit?: number, actorId?: number) => Promise<any[]>;
      };
      promotions: {
        listActive: () => Promise<any[]>;
        list: () => Promise<any[]>;
        create: (actorId: number, input: any) => Promise<any>;
        update: (actorId: number, id: number, input: any) => Promise<void>;
        delete: (actorId: number, id: number) => Promise<void>;
      };
      settings: { get: () => Promise<Record<string, string>>; set: (actorId: number, key: string, value: string) => Promise<void> };
      backup: {
        create: (actorId: number, destPath: string) => Promise<any>;
        restore: (actorId: number, sourcePath: string) => Promise<void>;
      };
      dialogs: {
        pickSavePath: (actorId: number, defaultName: string) => Promise<string | null>;
        pickOpenPath: (actorId: number, extensions: string[]) => Promise<string | null>;
      };
      import: {
        preview: (actorId: number, filePath: string) => Promise<any>;
        commit: (actorId: number, input: any) => Promise<any>;
        history: (actorId: number, limit?: number) => Promise<any[]>;
      };
      print: { receipt: (html: string) => Promise<void> };
    };
  }
}
