import { create } from 'zustand';

export interface CurrentUser {
  id: number;
  username: string;
  full_name: string;
  role: 'admin' | 'manager' | 'cashier';
}

interface AuthState {
  user: CurrentUser | null;
  login: (username: string, password: string) => Promise<void>;
  logout: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  login: async (username, password) => {
    const user = await window.api.auth.login(username, password);
    set({ user });
  },
  logout: () => set({ user: null }),
}));
