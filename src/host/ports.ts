import {
  JiraBridgeError,
  type ConfigStore,
  type CredentialsProvider,
  type JiraConnectionConfig,
  type JiraCredential,
  type Logger,
} from '@jira-bridge/core';
import { credentialRef, type CredentialProvider } from '@deepseek-ai/dsh-credentials';
import { credentialRefOf } from './config.js';
import type { ShellStore } from './store.js';

export type HostCredentialResolver = Pick<CredentialProvider, 'resolve'>;

export function createShellConfigStore(store: ShellStore): ConfigStore {
  function toCoreConnection(conn: ReturnType<ShellStore['getSettings']>['connections'][number]): JiraConnectionConfig {
    return {
      name: conn.name,
      baseUrl: conn.url,
      timeoutMs: conn.timeoutMs,
      authRef: conn.authRef,
      ...(conn.deploymentMode !== undefined ? { deploymentMode: conn.deploymentMode } : {}),
      ...(conn.apiVersion !== undefined ? { apiVersion: conn.apiVersion } : {}),
    };
  }

  return {
    async getConnection(name: string): Promise<JiraConnectionConfig | undefined> {
      const lower = name.toLowerCase();
      const found = store
        .getSettings()
        .connections.find((c) => c.name.toLowerCase() === lower);
      return found ? toCoreConnection(found) : undefined;
    },
    async listConnections(): Promise<JiraConnectionConfig[]> {
      return store.getSettings().connections.map(toCoreConnection);
    },
    async getDefaultConnectionName(): Promise<string | undefined> {
      return store.getSettings().defaultConnection;
    },
  };
}

export function createShellCredentialsProvider(
  store: ShellStore,
  hostCredentials?: HostCredentialResolver,
): CredentialsProvider {
  return {
    async resolve(connectionName?: string): Promise<JiraCredential | undefined> {
      if (!hostCredentials) return undefined;
      const settings = store.getSettings();
      const targetName = connectionName ?? settings.defaultConnection;
      if (!targetName) return undefined;

      const conn = settings.connections.find(
        (c) => c.name.toLowerCase() === targetName.toLowerCase(),
      );
      if (!conn) return undefined;

      const expectedRef = credentialRefOf(conn.name);
      const refName = conn.authRef || expectedRef;
      if (refName !== expectedRef) {
        throw new JiraBridgeError(
          'validation',
          `连接 "${conn.name}" 的凭据引用 "${refName}" 不符合命名空间约束 "${expectedRef}"`,
        );
      }
      const resolved = await hostCredentials.resolve(credentialRef(refName));
      const token = resolved?.value;
      if (!token) return undefined;

      return {
        type: 'pat',
        token,
        boundBaseUrl: conn.url,
      };
    },
  };
}

export function createShellLogger(prefix = '[dsh-jira-panel]'): Logger {
  return {
    debug(message, meta) {
      if (meta !== undefined) console.debug(prefix, message, meta);
      else console.debug(prefix, message);
    },
    info(message, meta) {
      if (meta !== undefined) console.info(prefix, message, meta);
      else console.info(prefix, message);
    },
    warn(message, meta) {
      if (meta !== undefined) console.warn(prefix, message, meta);
      else console.warn(prefix, message);
    },
    error(message, meta) {
      if (meta !== undefined) console.error(prefix, message, meta);
      else console.error(prefix, message);
    },
  };
}
