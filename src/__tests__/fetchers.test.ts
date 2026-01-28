/**
 * Tests for CPI Data Fetchers
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import {
  fetchFromFRED,
  fetchFromWorldBank,
  fetchFromIMF,
  fetchCPIData,
} from '../fetchers';
import type { FREDResponse, WorldBankResponse, IMFResponse } from '../types';

// Store original fetch
const originalFetch = globalThis.fetch;

// Helper to mock fetch
function mockFetch(handler: (url: string | URL | Request) => Promise<Response>): void {
  (globalThis as { fetch: typeof fetch }).fetch = handler as typeof fetch;
}

describe('CPI Fetchers', () => {
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  describe('fetchFromFRED', () => {
    it('should fetch and parse FRED data correctly', async () => {
      const mockFREDResponse: FREDResponse = {
        observations: [
          { realtime_start: '2024-01-01', realtime_end: '2024-01-01', date: '2024-01-01', value: '118.5' },
          { realtime_start: '2023-12-01', realtime_end: '2023-12-01', date: '2023-12-01', value: '118.0' },
          { realtime_start: '2023-11-01', realtime_end: '2023-11-01', date: '2023-11-01', value: '117.5' },
          { realtime_start: '2023-10-01', realtime_end: '2023-10-01', date: '2023-10-01', value: '117.2' },
          { realtime_start: '2023-09-01', realtime_end: '2023-09-01', date: '2023-09-01', value: '116.8' },
          { realtime_start: '2023-08-01', realtime_end: '2023-08-01', date: '2023-08-01', value: '116.5' },
          { realtime_start: '2023-07-01', realtime_end: '2023-07-01', date: '2023-07-01', value: '116.2' },
          { realtime_start: '2023-06-01', realtime_end: '2023-06-01', date: '2023-06-01', value: '115.9' },
          { realtime_start: '2023-05-01', realtime_end: '2023-05-01', date: '2023-05-01', value: '115.5' },
          { realtime_start: '2023-04-01', realtime_end: '2023-04-01', date: '2023-04-01', value: '115.2' },
          { realtime_start: '2023-03-01', realtime_end: '2023-03-01', date: '2023-03-01', value: '114.8' },
          { realtime_start: '2023-02-01', realtime_end: '2023-02-01', date: '2023-02-01', value: '114.5' },
          { realtime_start: '2023-01-01', realtime_end: '2023-01-01', date: '2023-01-01', value: '114.0' },
        ],
        units: 'Index 2015=100',
        count: 13,
      };

      mockFetch(() =>
        Promise.resolve(new Response(JSON.stringify(mockFREDResponse), { status: 200 }))
      );

      const result = await fetchFromFRED('test-api-key', { periods: 12 });

      expect(result.current.value).toBe(118.5);
      expect(result.current.date).toBe('2024-01-01');
      expect(result.current.baseYear).toBe('2015=100');
      expect(result.previous?.value).toBe(118.0);
      expect(result.source.name).toContain('FRED');
      expect(result.country).toBe('KR');
      expect(result.countryName).toBe('South Korea');
      
      // Verify MoM change calculation
      expect(result.current.momChange).toBeDefined();
      const expectedMom = ((118.5 - 118.0) / 118.0) * 100;
      expect(result.current.momChange).toBeCloseTo(expectedMom, 1);

      // Verify YoY change calculation (index 12 = one year ago)
      expect(result.current.yoyChange).toBeDefined();
      const expectedYoy = ((118.5 - 114.0) / 114.0) * 100;
      expect(result.current.yoyChange).toBeCloseTo(expectedYoy, 1);
    });

    it('should handle empty observations', async () => {
      mockFetch(() =>
        Promise.resolve(new Response(JSON.stringify({ observations: [], count: 0 }), { status: 200 }))
      );

      await expect(fetchFromFRED('test-api-key')).rejects.toThrow('No CPI data available from FRED');
    });

    it('should handle API errors', async () => {
      mockFetch(() =>
        Promise.resolve(new Response('Unauthorized', { status: 401, statusText: 'Unauthorized' }))
      );

      await expect(fetchFromFRED('invalid-key')).rejects.toThrow('FRED API error: 401');
    });

    it('should filter out missing values', async () => {
      const mockResponse: FREDResponse = {
        observations: [
          { realtime_start: '2024-01-01', realtime_end: '2024-01-01', date: '2024-01-01', value: '.' },
          { realtime_start: '2023-12-01', realtime_end: '2023-12-01', date: '2023-12-01', value: '118.0' },
          { realtime_start: '2023-11-01', realtime_end: '2023-11-01', date: '2023-11-01', value: '117.5' },
        ],
        units: 'Index 2015=100',
        count: 3,
      };

      mockFetch(() =>
        Promise.resolve(new Response(JSON.stringify(mockResponse), { status: 200 }))
      );

      const result = await fetchFromFRED('test-api-key');

      // Should skip the '.' value and use 118.0 as current
      expect(result.current.value).toBe(118.0);
    });
  });

  describe('fetchFromWorldBank', () => {
    it('should fetch and parse World Bank data correctly', async () => {
      const mockCPIResponse: WorldBankResponse = [
        { page: 1, pages: 1, per_page: 50, total: 2 },
        [
          {
            indicator: { id: 'FP.CPI.TOTL', value: 'Consumer price index' },
            country: { id: 'KR', value: 'Korea, Rep.' },
            countryiso3code: 'KOR',
            date: '2023',
            value: 115.5,
            unit: '',
            obs_status: '',
            decimal: 1,
          },
          {
            indicator: { id: 'FP.CPI.TOTL', value: 'Consumer price index' },
            country: { id: 'KR', value: 'Korea, Rep.' },
            countryiso3code: 'KOR',
            date: '2022',
            value: 112.0,
            unit: '',
            obs_status: '',
            decimal: 1,
          },
        ],
      ];

      const mockInflationResponse: WorldBankResponse = [
        { page: 1, pages: 1, per_page: 50, total: 2 },
        [
          {
            indicator: { id: 'FP.CPI.TOTL.ZG', value: 'Inflation' },
            country: { id: 'KR', value: 'Korea, Rep.' },
            countryiso3code: 'KOR',
            date: '2023',
            value: 3.5,
            unit: '',
            obs_status: '',
            decimal: 1,
          },
          {
            indicator: { id: 'FP.CPI.TOTL.ZG', value: 'Inflation' },
            country: { id: 'KR', value: 'Korea, Rep.' },
            countryiso3code: 'KOR',
            date: '2022',
            value: 5.1,
            unit: '',
            obs_status: '',
            decimal: 1,
          },
        ],
      ];

      let callCount = 0;
      mockFetch(() => {
        callCount++;
        const response = callCount === 1 ? mockCPIResponse : mockInflationResponse;
        return Promise.resolve(new Response(JSON.stringify(response), { status: 200 }));
      });

      const result = await fetchFromWorldBank({ periods: 5 });

      expect(result.current.value).toBe(115.5);
      expect(result.current.date).toBe('2023');
      expect(result.current.baseYear).toBe('2010=100');
      expect(result.current.yoyChange).toBe(3.5);
      expect(result.previous?.value).toBe(112.0);
      expect(result.source.name).toContain('World Bank');
      expect(result.country).toBe('KR');
    });

    it('should handle empty data', async () => {
      const mockEmptyResponse: WorldBankResponse = [
        { page: 1, pages: 0, per_page: 50, total: 0 },
        [],
      ];

      mockFetch(() =>
        Promise.resolve(new Response(JSON.stringify(mockEmptyResponse), { status: 200 }))
      );

      await expect(fetchFromWorldBank()).rejects.toThrow('No CPI data available from World Bank');
    });

    it('should handle null values in data', async () => {
      const mockResponse: WorldBankResponse = [
        { page: 1, pages: 1, per_page: 50, total: 3 },
        [
          {
            indicator: { id: 'FP.CPI.TOTL', value: 'CPI' },
            country: { id: 'KR', value: 'Korea' },
            countryiso3code: 'KOR',
            date: '2024',
            value: null,
            unit: '',
            obs_status: '',
            decimal: 1,
          },
          {
            indicator: { id: 'FP.CPI.TOTL', value: 'CPI' },
            country: { id: 'KR', value: 'Korea' },
            countryiso3code: 'KOR',
            date: '2023',
            value: 115.5,
            unit: '',
            obs_status: '',
            decimal: 1,
          },
        ],
      ];

      mockFetch(() =>
        Promise.resolve(new Response(JSON.stringify(mockResponse), { status: 200 }))
      );

      const result = await fetchFromWorldBank();

      // Should skip null value and use 115.5 as current
      expect(result.current.value).toBe(115.5);
      expect(result.current.date).toBe('2023');
    });
  });

  describe('fetchFromIMF', () => {
    it('should fetch and parse IMF data correctly', async () => {
      const mockIMFResponse: IMFResponse = {
        CompactData: {
          DataSet: {
            Series: {
              '@FREQ': 'M',
              '@REF_AREA': 'KR',
              '@INDICATOR': 'PCPI_IX',
              Obs: [
                { '@TIME_PERIOD': '2024-01', '@OBS_VALUE': '118.5' },
                { '@TIME_PERIOD': '2023-12', '@OBS_VALUE': '118.0' },
                { '@TIME_PERIOD': '2023-11', '@OBS_VALUE': '117.5' },
                { '@TIME_PERIOD': '2023-10', '@OBS_VALUE': '117.2' },
                { '@TIME_PERIOD': '2023-09', '@OBS_VALUE': '116.8' },
                { '@TIME_PERIOD': '2023-08', '@OBS_VALUE': '116.5' },
                { '@TIME_PERIOD': '2023-07', '@OBS_VALUE': '116.2' },
                { '@TIME_PERIOD': '2023-06', '@OBS_VALUE': '115.9' },
                { '@TIME_PERIOD': '2023-05', '@OBS_VALUE': '115.5' },
                { '@TIME_PERIOD': '2023-04', '@OBS_VALUE': '115.2' },
                { '@TIME_PERIOD': '2023-03', '@OBS_VALUE': '114.8' },
                { '@TIME_PERIOD': '2023-02', '@OBS_VALUE': '114.5' },
                { '@TIME_PERIOD': '2023-01', '@OBS_VALUE': '114.0' },
              ],
            },
          },
        },
      };

      mockFetch(() =>
        Promise.resolve(new Response(JSON.stringify(mockIMFResponse), { status: 200 }))
      );

      const result = await fetchFromIMF({ periods: 12 });

      expect(result.current.value).toBe(118.5);
      expect(result.current.date).toBe('2024-01-01');
      expect(result.current.baseYear).toBe('2010=100');
      expect(result.previous?.value).toBe(118.0);
      expect(result.source.name).toContain('IMF');
      expect(result.country).toBe('KR');

      // Verify MoM change
      expect(result.current.momChange).toBeDefined();
    });

    it('should handle single observation', async () => {
      const mockIMFResponse: IMFResponse = {
        CompactData: {
          DataSet: {
            Series: {
              '@FREQ': 'M',
              '@REF_AREA': 'KR',
              '@INDICATOR': 'PCPI_IX',
              Obs: { '@TIME_PERIOD': '2024-01', '@OBS_VALUE': '118.5' },
            },
          },
        },
      };

      mockFetch(() =>
        Promise.resolve(new Response(JSON.stringify(mockIMFResponse), { status: 200 }))
      );

      const result = await fetchFromIMF();

      expect(result.current.value).toBe(118.5);
      expect(result.previous).toBeUndefined();
    });

    it('should handle missing data structure', async () => {
      const mockEmptyResponse = {
        CompactData: {
          DataSet: {
            Series: {},
          },
        },
      };

      mockFetch(() =>
        Promise.resolve(new Response(JSON.stringify(mockEmptyResponse), { status: 200 }))
      );

      await expect(fetchFromIMF()).rejects.toThrow('No CPI data available from IMF');
    });
  });

  describe('fetchCPIData (with fallback)', () => {
    it('should use FRED when API key is provided', async () => {
      const mockFREDResponse: FREDResponse = {
        observations: [
          { realtime_start: '2024-01-01', realtime_end: '2024-01-01', date: '2024-01-01', value: '118.5' },
          { realtime_start: '2023-12-01', realtime_end: '2023-12-01', date: '2023-12-01', value: '118.0' },
        ],
        units: 'Index 2015=100',
        count: 2,
      };

      mockFetch(() =>
        Promise.resolve(new Response(JSON.stringify(mockFREDResponse), { status: 200 }))
      );

      const result = await fetchCPIData({}, 'test-api-key');

      expect(result.source.name).toContain('FRED');
    });

    it('should fall back to IMF when FRED fails', async () => {
      const mockIMFResponse: IMFResponse = {
        CompactData: {
          DataSet: {
            Series: {
              '@FREQ': 'M',
              '@REF_AREA': 'KR',
              '@INDICATOR': 'PCPI_IX',
              Obs: [
                { '@TIME_PERIOD': '2024-01', '@OBS_VALUE': '118.5' },
                { '@TIME_PERIOD': '2023-12', '@OBS_VALUE': '118.0' },
              ],
            },
          },
        },
      };

      mockFetch((url) => {
        const urlStr = url.toString();
        if (urlStr.includes('stlouisfed.org')) {
          return Promise.resolve(new Response('Unauthorized', { status: 401, statusText: 'Unauthorized' }));
        }
        return Promise.resolve(new Response(JSON.stringify(mockIMFResponse), { status: 200 }));
      });

      const result = await fetchCPIData({}, 'invalid-key');

      expect(result.source.name).toContain('IMF');
    });

    it('should use IMF when no API key is provided', async () => {
      const mockIMFResponse: IMFResponse = {
        CompactData: {
          DataSet: {
            Series: {
              '@FREQ': 'M',
              '@REF_AREA': 'KR',
              '@INDICATOR': 'PCPI_IX',
              Obs: [
                { '@TIME_PERIOD': '2024-01', '@OBS_VALUE': '118.5' },
              ],
            },
          },
        },
      };

      mockFetch(() =>
        Promise.resolve(new Response(JSON.stringify(mockIMFResponse), { status: 200 }))
      );

      const result = await fetchCPIData({});

      expect(result.source.name).toContain('IMF');
    });

    it('should fall back to World Bank when IMF fails', async () => {
      const mockWorldBankResponse: WorldBankResponse = [
        { page: 1, pages: 1, per_page: 50, total: 1 },
        [
          {
            indicator: { id: 'FP.CPI.TOTL', value: 'CPI' },
            country: { id: 'KR', value: 'Korea' },
            countryiso3code: 'KOR',
            date: '2023',
            value: 115.5,
            unit: '',
            obs_status: '',
            decimal: 1,
          },
        ],
      ];

      mockFetch((url) => {
        const urlStr = url.toString();
        if (urlStr.includes('imf.org')) {
          return Promise.resolve(new Response('Server Error', { status: 500 }));
        }
        return Promise.resolve(new Response(JSON.stringify(mockWorldBankResponse), { status: 200 }));
      });

      const result = await fetchCPIData({});

      expect(result.source.name).toContain('World Bank');
    });

    it('should throw error when all sources fail', async () => {
      mockFetch(() =>
        Promise.resolve(new Response('Server Error', { status: 500 }))
      );

      await expect(fetchCPIData({})).rejects.toThrow('Failed to fetch CPI data from all sources');
    });
  });
});

describe('CPI Data Validation', () => {
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('should return valid CPI structure', async () => {
    const mockFREDResponse: FREDResponse = {
      observations: [
        { realtime_start: '2024-01-01', realtime_end: '2024-01-01', date: '2024-01-01', value: '118.5' },
        { realtime_start: '2023-12-01', realtime_end: '2023-12-01', date: '2023-12-01', value: '118.0' },
      ],
      units: 'Index 2015=100',
      count: 2,
    };

    mockFetch(() =>
      Promise.resolve(new Response(JSON.stringify(mockFREDResponse), { status: 200 }))
    );

    const result = await fetchCPIData({}, 'test-key');

    // Validate required fields
    expect(result).toHaveProperty('current');
    expect(result).toHaveProperty('source');
    expect(result).toHaveProperty('fetchedAt');
    expect(result).toHaveProperty('country');
    expect(result).toHaveProperty('countryName');

    // Validate current data point
    expect(result.current).toHaveProperty('date');
    expect(result.current).toHaveProperty('value');
    expect(result.current).toHaveProperty('baseYear');

    // Validate types
    expect(typeof result.current.value).toBe('number');
    expect(typeof result.current.date).toBe('string');
    expect(result.country).toBe('KR');
    expect(result.countryName).toBe('South Korea');

    // Validate fetchedAt is valid ISO date
    expect(new Date(result.fetchedAt).toISOString()).toBe(result.fetchedAt);
  });
});
