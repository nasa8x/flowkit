import { create } from 'zustand';
import type { ExtensionState, ExtensionMetrics, RequestLogEntry, StatusResponse } from './types';

export interface IConnectionState {
    connected: boolean;
    status: ExtensionState;
    isManualDisconnect: boolean;
    hasToken: boolean;
    tokenAge: number | null;
    metrics: ExtensionMetrics;
    logs: RequestLogEntry[];
}

interface IAppStore {
    connection: IConnectionState;
    setConnectionStatus: (status: Partial<StatusResponse>) => void;
    updateMetrics: (metrics: ExtensionMetrics) => void;
    setRequestLog: (log: RequestLogEntry[]) => void;
}

const DEFAULT_CONNECTION_STATE: IConnectionState = {
    connected: false,
    status: 'off',
    isManualDisconnect: false,
    hasToken: false,
    tokenAge: null,
    metrics: {
        request: 0,
        success: 0,
        failed: 0,
        captcha: 0,
        error: null,
    },
    logs: [],
};

export const useAppStore = create<IAppStore>((set) => ({
    connection: { ...DEFAULT_CONNECTION_STATE },

    setConnectionStatus: (status) =>
        set((state) => ({
            connection: {
                ...state.connection,
                connected: status.connected ?? state.connection.connected,
                status: status.status ?? state.connection.status,
                isManualDisconnect: status.manualDisconnect ?? state.connection.isManualDisconnect,
                hasToken: status.hasToken ?? state.connection.hasToken,
                tokenAge: status.tokenAge ?? state.connection.tokenAge,
                metrics: status.metrics ?? state.connection.metrics,
            },
        })),

    updateMetrics: (metrics) =>
        set((state) => ({
            connection: { ...state.connection, metrics },
        })),

    setRequestLog: (log) =>
        set((state) => ({
            connection: { ...state.connection, logs: log },
        })),
}));
