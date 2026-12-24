// The settings of the server, from environment variables. The defaults suit a checkout next to
// those of oecm-tools and domain-map; the image sets its own.

import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const REPOSITORY = resolve(import.meta.dirname, '../../..');

/** The names of this computer. No website can take them, and the health check of the image uses one. */
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

export interface ServiceConfig {
  /** Where this server reaches the service, such as "http://structurizr:8080". */
  url: string;
  /** Where the browser reaches it: a URL, or ":" and a port of the host the portal is opened on. */
  address: string;
}

/** Who a service is asked as. */
export interface Account {
  name: string;
  password: string;
}

export interface Config {
  port: number;
  /** The interface to listen on. */
  host: string;
  /** Where the browser opens this server, when that is not its port on this computer. */
  address: string | undefined;
  /** The names that requests may address this server by; "*" for any. */
  allowedHosts: string[];
  /** The directory with the model of the user. */
  model: string;
  /** Whether there is one: it was named, or the default directory exists. */
  hasModel: boolean;
  /** The root document in it; without it, the first of oecm.yaml, oecm.yml and oecm.json. */
  modelFile: string | undefined;
  /** Where the exports are written, a directory for each format. */
  exports: string;
  /** How often the model is checked for changes, in milliseconds. */
  pollInterval: number;
  /** A checkout of oecm-tools with its dependencies. */
  tools: string;
  /** A checkout of oecm-examples. */
  examples: string;
  /** A checkout of domain-map with its dependencies and the built viewer. */
  domainMap: string;
  /** Archi; without it, its report is left out. */
  archi: string | undefined;
  /** The built portal. */
  portal: string;
  structurizr: ServiceConfig | undefined;
  /** With the account that sends the model, and the name of the one that the gateway signs in as. */
  archipulse: (ServiceConfig & { account: Account; reader: string }) | undefined;
  backstage: ServiceConfig | undefined;
  marquez: (ServiceConfig & { api: string }) | undefined;
}

export class ConfigError extends Error {}

export function readConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const text = (name: string): string | undefined => env[name]?.trim() || undefined;
  const number = (name: string, fallback: number, least: number): number => {
    const value = text(name);
    if (value === undefined) return fallback;
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < least)
      throw new ConfigError(`${name} must be a whole number of at least ${least}, not "${value}"`);
    return parsed;
  };
  const url = (name: string): string | undefined => {
    const value = text(name);
    if (value === undefined) return undefined;
    if (!URL.canParse(value) || !/^https?:$/.test(new URL(value).protocol))
      throw new ConfigError(`${name} must be an http or https URL, not "${value}"`);
    return value.replace(/\/+$/, '');
  };
  const service = (name: string): ServiceConfig | undefined => {
    const internal = url(`${name}_URL`);
    if (internal === undefined) return undefined;
    const address = text(`${name}_ADDRESS`);
    if (address === undefined) return { url: internal, address: internal };
    if (/^:?\d+$/.test(address)) return { url: internal, address: `:${address.replace(/^:/, '')}` };
    return { url: internal, address: url(`${name}_ADDRESS`)! };
  };
  const model = resolve(text('OECM_MODEL_DIR') ?? join(REPOSITORY, 'model'));
  const marquez = service('MARQUEZ');
  const marquezApi = url('MARQUEZ_API_URL');
  if (marquez !== undefined && marquezApi === undefined)
    throw new ConfigError('MARQUEZ_URL needs MARQUEZ_API_URL, which the lineage is sent to');
  const archipulse = service('ARCHIPULSE');
  const account = text('ARCHIPULSE_ACCOUNT');
  const reader = text('ARCHIPULSE_READER');
  if (archipulse !== undefined && (account === undefined || reader === undefined))
    throw new ConfigError('ARCHIPULSE_URL needs ARCHIPULSE_ACCOUNT and ARCHIPULSE_READER');

  return {
    port: number('PRISM_PORT', 8080, 0),
    host: text('PRISM_LISTEN') ?? '127.0.0.1',
    address: url('PRISM_ADDRESS'),
    allowedHosts: readHosts(env),
    model,
    hasModel: text('OECM_MODEL_DIR') !== undefined || existsSync(model),
    modelFile: text('OECM_MODEL_FILE'),
    exports: resolve(text('PRISM_EXPORTS_DIR') ?? join(REPOSITORY, '.prism/exports')),
    pollInterval: number('PRISM_POLL_INTERVAL', 1000, 100),
    tools: resolve(text('OECM_TOOLS_DIR') ?? join(REPOSITORY, '../oecm-tools')),
    examples: resolve(text('OECM_EXAMPLES_DIR') ?? join(REPOSITORY, '../oecm-examples')),
    domainMap: resolve(text('DOMAIN_MAP_DIR') ?? join(REPOSITORY, '../domain-map')),
    archi: text('ARCHI_DIR'),
    portal: resolve(text('PRISM_PORTAL_DIR') ?? join(REPOSITORY, 'packages/portal/dist')),
    structurizr: service('STRUCTURIZR'),
    archipulse:
      archipulse === undefined
        ? undefined
        : {
            ...archipulse,
            account: readAccount('ARCHIPULSE_ACCOUNT', account!),
            reader: reader!,
          },
    backstage: service('BACKSTAGE'),
    marquez: marquez === undefined ? undefined : { ...marquez, api: marquezApi! },
  };
}

/** Reads a name and a password with a colon between them. */
export function readAccount(setting: string, value: string): Account {
  const [, name, password] = /^([^:]+):(.+)$/.exec(value) ?? [];
  if (name === undefined || password === undefined)
    throw new ConfigError(`${setting} must be a name and a password with ":" between them`);
  return { name, password };
}

/** The names that requests may use: those of this computer, and those that PRISM_HOSTS adds. */
export function readHosts(env: NodeJS.ProcessEnv): string[] {
  const added = (env['PRISM_HOSTS'] ?? '').split(',').map((name) => name.trim().toLowerCase());
  return [...new Set([...LOCAL_HOSTS, ...added])].filter((name) => name !== '');
}
