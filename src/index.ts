/**
 * Korea CPI Agent
 * 
 * A Lucid Agent that returns accurate Consumer Price Index (CPI) data
 * for South Korea from multiple reliable sources.
 */

import { createAgent } from '@lucid-agents/core';
import { http } from '@lucid-agents/http';
import { createAgentApp } from '@lucid-agents/hono';
import { z } from 'zod';
import { fetchCPIData, fetchFromFRED, fetchFromWorldBank, fetchFromIMF } from './fetchers';
import type { CPIResponse, GetCPIOptions } from './types';

// Environment variables
const FRED_API_KEY = process.env.FRED_API_KEY;
const PORT = Number(process.env.PORT ?? 3000);

// Input validation schemas
const GetCPIInputSchema = z.object({
  periods: z.number().min(0).max(120).optional().default(0)
    .describe('Number of historical periods to include (0-120)'),
  frequency: z.enum(['monthly', 'annual']).optional().default('monthly')
    .describe('Data frequency: monthly or annual'),
  startDate: z.string().optional()
    .describe('Start date for historical data (YYYY-MM-DD or YYYY-MM)'),
  endDate: z.string().optional()
    .describe('End date for historical data (YYYY-MM-DD or YYYY-MM)'),
  source: z.enum(['auto', 'fred', 'worldbank', 'imf']).optional().default('auto')
    .describe('Data source preference (auto uses fallback strategy)'),
});

const GetInflationInputSchema = z.object({
  periods: z.number().min(0).max(120).optional().default(12)
    .describe('Number of periods to calculate inflation over'),
});

// Output schemas for documentation
const CPIDataPointSchema = z.object({
  date: z.string().describe('Date of the CPI measurement'),
  value: z.number().describe('CPI index value'),
  baseYear: z.string().describe('Base year for the index (e.g., "2015=100")'),
  yoyChange: z.number().optional().describe('Year-over-year change in percentage'),
  momChange: z.number().optional().describe('Month-over-month change in percentage'),
});

const CPIResponseSchema = z.object({
  current: CPIDataPointSchema.describe('Current/latest CPI data'),
  previous: CPIDataPointSchema.optional().describe('Previous period data'),
  history: z.array(CPIDataPointSchema).optional().describe('Historical data points'),
  source: z.object({
    name: z.string(),
    endpoint: z.string(),
    originalSource: z.string(),
    url: z.string(),
  }).describe('Data source information'),
  fetchedAt: z.string().describe('ISO timestamp of data fetch'),
  country: z.literal('KR'),
  countryName: z.literal('South Korea'),
});

async function main() {
  // Create the agent
  const agent = await createAgent({
    name: 'korea-cpi-agent',
    version: '1.0.0',
    description: 'Returns accurate Consumer Price Index (CPI) data for South Korea from multiple reliable sources including FRED, IMF, and World Bank.',
  })
    .use(http())
    .build();

  // Create Hono app from agent
  const { app, addEntrypoint } = await createAgentApp(agent);

  // Main entrypoint: Get CPI data
  addEntrypoint({
    key: 'get-cpi',
    description: 'Get current and historical Consumer Price Index (CPI) data for South Korea. Returns the CPI index value, inflation rates, and data source attribution.',
    input: GetCPIInputSchema,
    output: CPIResponseSchema,
    async handler(ctx) {
      const { periods, frequency, startDate, endDate, source } = ctx.input;

      const options: GetCPIOptions = {
        periods,
        frequency,
        startDate,
        endDate,
      };

      let result: CPIResponse;

      try {
        switch (source) {
          case 'fred':
            if (!FRED_API_KEY) {
              throw new Error('FRED_API_KEY environment variable is required for FRED source');
            }
            result = await fetchFromFRED(FRED_API_KEY, options);
            break;
          case 'worldbank':
            result = await fetchFromWorldBank(options);
            break;
          case 'imf':
            result = await fetchFromIMF(options);
            break;
          case 'auto':
          default:
            result = await fetchCPIData(options, FRED_API_KEY);
            break;
        }

        return { output: result };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to fetch CPI data';
        throw new Error(message);
      }
    },
  });

  // Get current inflation rate
  addEntrypoint({
    key: 'get-inflation',
    description: 'Get the current inflation rate (year-over-year CPI change) for South Korea.',
    input: GetInflationInputSchema,
    output: z.object({
      inflationRate: z.number().describe('Current inflation rate as a percentage'),
      period: z.string().describe('The period for which inflation is calculated'),
      previousPeriod: z.string().optional().describe('The comparison period'),
      source: z.string().describe('Data source name'),
      fetchedAt: z.string().describe('ISO timestamp'),
    }),
    async handler(ctx) {
      const { periods } = ctx.input;

      const cpiData = await fetchCPIData({ periods }, FRED_API_KEY);

      const inflationRate = cpiData.current.yoyChange;
      if (inflationRate === undefined) {
        throw new Error('Year-over-year inflation rate not available');
      }

      return {
        output: {
          inflationRate,
          period: cpiData.current.date,
          previousPeriod: cpiData.previous?.date,
          source: cpiData.source.name,
          fetchedAt: cpiData.fetchedAt,
        },
      };
    },
  });

  // Get CPI comparison between two dates
  addEntrypoint({
    key: 'compare-cpi',
    description: 'Compare CPI values between two periods to calculate inflation over a custom time range.',
    input: z.object({
      startDate: z.string().describe('Start date (YYYY-MM-DD or YYYY-MM)'),
      endDate: z.string().describe('End date (YYYY-MM-DD or YYYY-MM)'),
    }),
    output: z.object({
      startCPI: CPIDataPointSchema,
      endCPI: CPIDataPointSchema,
      change: z.number().describe('Absolute change in CPI'),
      percentChange: z.number().describe('Percentage change in CPI'),
      annualizedRate: z.number().optional().describe('Annualized inflation rate'),
      source: z.string(),
      fetchedAt: z.string(),
    }),
    async handler(ctx) {
      const { startDate, endDate } = ctx.input;

      // Fetch data with enough history to cover both dates
      const cpiData = await fetchCPIData({ periods: 120 }, FRED_API_KEY);

      if (!cpiData.history || cpiData.history.length === 0) {
        throw new Error('Historical data not available for comparison');
      }

      // Find the closest data points to the requested dates
      const findClosest = (targetDate: string) => {
        const target = new Date(targetDate).getTime();
        return cpiData.history!.reduce((closest, current) => {
          const currentDiff = Math.abs(new Date(current.date).getTime() - target);
          const closestDiff = Math.abs(new Date(closest.date).getTime() - target);
          return currentDiff < closestDiff ? current : closest;
        });
      };

      const startCPI = findClosest(startDate);
      const endCPI = findClosest(endDate);

      const change = endCPI.value - startCPI.value;
      const percentChange = (change / startCPI.value) * 100;

      // Calculate annualized rate
      const startTime = new Date(startCPI.date).getTime();
      const endTime = new Date(endCPI.date).getTime();
      const yearsElapsed = (endTime - startTime) / (365.25 * 24 * 60 * 60 * 1000);
      const annualizedRate = yearsElapsed > 0 
        ? (Math.pow(endCPI.value / startCPI.value, 1 / yearsElapsed) - 1) * 100 
        : undefined;

      return {
        output: {
          startCPI,
          endCPI,
          change: Math.round(change * 100) / 100,
          percentChange: Math.round(percentChange * 100) / 100,
          annualizedRate: annualizedRate !== undefined 
            ? Math.round(annualizedRate * 100) / 100 
            : undefined,
          source: cpiData.source.name,
          fetchedAt: cpiData.fetchedAt,
        },
      };
    },
  });

  // Health check / info endpoint
  addEntrypoint({
    key: 'info',
    description: 'Get information about the Korea CPI Agent and available data sources.',
    input: z.object({}),
    output: z.object({
      name: z.string(),
      version: z.string(),
      description: z.string(),
      availableSources: z.array(z.object({
        name: z.string(),
        requiresApiKey: z.boolean(),
        frequency: z.string(),
        notes: z.string(),
      })),
      fredApiKeyConfigured: z.boolean(),
    }),
    async handler() {
      return {
        output: {
          name: 'korea-cpi-agent',
          version: '1.0.0',
          description: 'Returns accurate Consumer Price Index (CPI) data for South Korea',
          availableSources: [
            {
              name: 'FRED (Federal Reserve Economic Data)',
              requiresApiKey: true,
              frequency: 'Monthly',
              notes: 'Primary source. Data from Statistics Korea via OECD. Base year: 2015=100',
            },
            {
              name: 'IMF (International Monetary Fund)',
              requiresApiKey: false,
              frequency: 'Monthly',
              notes: 'No authentication required. SDMX format. Base year: 2010=100',
            },
            {
              name: 'World Bank',
              requiresApiKey: false,
              frequency: 'Annual only',
              notes: 'No authentication required. Annual data only. Base year: 2010=100',
            },
          ],
          fredApiKeyConfigured: !!FRED_API_KEY,
        },
      };
    },
  });

  console.log(`Korea CPI Agent starting on port ${PORT}...`);
  console.log(`FRED API Key: ${FRED_API_KEY ? 'Configured' : 'Not configured (using fallback sources)'}`);

  return {
    port: PORT,
    fetch: app.fetch,
  };
}

// Export for Bun
const server: Promise<{ port: number; fetch: (request: Request) => Response | Promise<Response> }> = main();
export default server;
