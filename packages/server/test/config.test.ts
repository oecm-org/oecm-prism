import { describe, expect, it } from 'vitest';
import { ConfigError, readConfig } from '../src/config.ts';

describe('readConfig', () => {
  it('leaves out the services without a URL', () => {
    const config = readConfig({});
    expect(config.port).toBe(8080);
    expect(config.host).toBe('127.0.0.1');
    const { structurizr, archipulse, marquez, backstage } = config;
    expect([structurizr, archipulse, marquez, backstage]).toEqual(Array(4).fill(undefined));
  });

  it('takes the address of a service as a port of the same host, or as a URL', () => {
    const at = (address: string) =>
      readConfig({ STRUCTURIZR_URL: 'http://structurizr:8080/', STRUCTURIZR_ADDRESS: address })
        .structurizr;
    expect(at(':8081')).toEqual({ url: 'http://structurizr:8080', address: ':8081' });
    expect(at('8081')?.address).toBe(':8081');
    expect(at('https://c4.example.com/')?.address).toBe('https://c4.example.com');
  });

  it('knows where the browser opens it only when that is said', () => {
    expect(readConfig({}).address).toBeUndefined();
    const config = readConfig({ PRISM_ADDRESS: 'http://prism.example.com:8080/' });
    expect(config.address).toBe('http://prism.example.com:8080');
  });

  it('takes the accounts of ArchiPulse', () => {
    const { archipulse } = readConfig({
      ARCHIPULSE_URL: 'http://archipulse:8080',
      ARCHIPULSE_ACCOUNT: 'prism@example.com:a:b',
      ARCHIPULSE_READER: 'reader',
    });
    expect(archipulse).toMatchObject({
      account: { name: 'prism@example.com', password: 'a:b' },
      reader: 'reader',
    });
  });

  it('takes an empty variable, which compose passes on, as unset', () => {
    expect(readConfig({ OECM_MODEL_FILE: '', PRISM_PORT: ' ' })).toEqual(readConfig({}));
  });

  it('adds names to those of this computer, which the health check of the image needs', () => {
    const local = ['localhost', '127.0.0.1', '[::1]'];
    expect(readConfig({}).allowedHosts).toEqual(local);
    expect(readConfig({ PRISM_HOSTS: 'Prism.example.com, localhost' }).allowedHosts).toEqual([
      ...local,
      'prism.example.com',
    ]);
  });

  it('names the variable that is wrong', () => {
    expect(() => readConfig({ PRISM_PORT: 'http' })).toThrow(ConfigError);
    expect(() => readConfig({ PRISM_POLL_INTERVAL: '5' })).toThrow('PRISM_POLL_INTERVAL');
    expect(() => readConfig({ BACKSTAGE_URL: 'backstage:7007' })).toThrow('BACKSTAGE_URL');
    expect(() => readConfig({ MARQUEZ_URL: 'http://marquez:3000' })).toThrow('MARQUEZ_API_URL');
    const archipulse = { ARCHIPULSE_URL: 'http://archipulse:8080', ARCHIPULSE_READER: 'reader' };
    expect(() => readConfig(archipulse)).toThrow('ARCHIPULSE_ACCOUNT');
    expect(() => readConfig({ ...archipulse, ARCHIPULSE_ACCOUNT: 'prism' })).toThrow(
      'ARCHIPULSE_ACCOUNT',
    );
  });
});
