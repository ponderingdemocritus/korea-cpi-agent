/**
 * CPI Data Fetchers
 * 
 * Multiple data source implementations for fetching South Korea CPI data.
 * Uses a fallback strategy: FRED (primary) -> World Bank -> IMF
 */

import type {
  CPIDataPoint,
  CPIResponse,
  CPISource,
  FREDResponse,
  WorldBankResponse,
  IMFResponse,
  GetCPIOptions,
  CPIError,
} from './types';

// FRED API Configuration
const FRED_BASE_URL = 'https://api.stlouisfed.org/fred';
const FRED_SERIES_ID = 'KORCPIALLMINMEI'; // South Korea CPI, Monthly, 2015=100
const FRED_INFLATION_SERIES = 'CPALTT01KRM659N'; // YoY % Change

// World Bank API Configuration
const WORLD_BANK_BASE_URL = 'https://api.worldbank.org/v2';
const WORLD_BANK_CPI_INDICATOR = 'FP.CPI.TOTL'; // CPI Index
const WORLD_BANK_INFLATION_INDICATOR = 'FP.CPI.TOTL.ZG'; // Inflation %

// IMF API Configuration
const IMF_BASE_URL = 'https://dataservices.imf.org/REST/SDMX_JSON.svc';

/**
 * Fetch CPI data from FRED (Federal Reserve Economic Data)
 * Primary data source - requires API key but provides most reliable monthly data
 */
export async function fetchFromFRED(
  apiKey: string,
  options: GetCPIOptions = {}
): Promise<CPIResponse> {
  const { periods = 12, startDate, endDate } = options;

  const params = new URLSearchParams({
    series_id: FRED_SERIES_ID,
    api_key: apiKey,
    file_type: 'json',
    sort_order: 'desc',
    limit: String(Math.max(periods + 1, 2)),
  });

  if (startDate) params.set('observation_start', startDate);
  if (endDate) params.set('observation_end', endDate);

  const url = `${FRED_BASE_URL}/series/observations?${params}`;
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`FRED API error: ${response.status} ${response.statusText}`);
  }

  const data: FREDResponse = await response.json();

  if (!data.observations || data.observations.length === 0) {
    throw new Error('No CPI data available from FRED');
  }

  const observations = data.observations.filter(obs => obs.value !== '.');
  
  const current = parseFloat(observations[0].value);
  const previous = observations.length > 1 ? parseFloat(observations[1].value) : undefined;
  
  // Calculate month-over-month change
  const momChange = previous !== undefined 
    ? ((current - previous) / previous) * 100 
    : undefined;

  // Calculate year-over-year change if we have enough data
  const yoyIndex = 12; // 12 months ago
  const yearAgo = observations.length > yoyIndex 
    ? parseFloat(observations[yoyIndex].value) 
    : undefined;
  const yoyChange = yearAgo !== undefined 
    ? ((current - yearAgo) / yearAgo) * 100 
    : undefined;

  const source: CPISource = {
    name: 'FRED (Federal Reserve Economic Data)',
    endpoint: FRED_BASE_URL,
    originalSource: 'Statistics Korea via OECD Main Economic Indicators',
    url: `https://fred.stlouisfed.org/series/${FRED_SERIES_ID}`,
  };

  const cpiResponse: CPIResponse = {
    current: {
      date: observations[0].date,
      value: current,
      baseYear: '2015=100',
      momChange: momChange !== undefined ? Math.round(momChange * 100) / 100 : undefined,
      yoyChange: yoyChange !== undefined ? Math.round(yoyChange * 100) / 100 : undefined,
    },
    source,
    fetchedAt: new Date().toISOString(),
    country: 'KR',
    countryName: 'South Korea',
  };

  if (previous !== undefined) {
    cpiResponse.previous = {
      date: observations[1].date,
      value: previous,
      baseYear: '2015=100',
    };
  }

  // Add historical data if requested
  if (periods > 0 && observations.length > 1) {
    cpiResponse.history = observations.slice(0, periods + 1).map((obs, idx) => {
      const val = parseFloat(obs.value);
      const prevVal = observations[idx + 1] ? parseFloat(observations[idx + 1].value) : undefined;
      const mom = prevVal !== undefined ? ((val - prevVal) / prevVal) * 100 : undefined;
      
      return {
        date: obs.date,
        value: val,
        baseYear: '2015=100',
        momChange: mom !== undefined ? Math.round(mom * 100) / 100 : undefined,
      };
    });
  }

  return cpiResponse;
}

/**
 * Fetch CPI data from World Bank API
 * No authentication required, but only provides annual data
 */
export async function fetchFromWorldBank(
  options: GetCPIOptions = {}
): Promise<CPIResponse> {
  const { periods = 5 } = options;

  // Fetch both CPI index and inflation rate
  const cpiUrl = `${WORLD_BANK_BASE_URL}/country/KR/indicator/${WORLD_BANK_CPI_INDICATOR}?format=json&per_page=${periods + 2}&MRV=${periods + 2}`;
  const inflationUrl = `${WORLD_BANK_BASE_URL}/country/KR/indicator/${WORLD_BANK_INFLATION_INDICATOR}?format=json&per_page=${periods + 2}&MRV=${periods + 2}`;

  const [cpiResponse, inflationResponse] = await Promise.all([
    fetch(cpiUrl),
    fetch(inflationUrl),
  ]);

  if (!cpiResponse.ok) {
    throw new Error(`World Bank API error: ${cpiResponse.status} ${cpiResponse.statusText}`);
  }

  const cpiData: WorldBankResponse = await cpiResponse.json();
  const inflationData: WorldBankResponse = inflationResponse.ok 
    ? await inflationResponse.json() 
    : null;

  if (!cpiData[1] || cpiData[1].length === 0) {
    throw new Error('No CPI data available from World Bank');
  }

  // Filter out null values and sort by date descending
  const validCpiData = cpiData[1]
    .filter(item => item.value !== null)
    .sort((a, b) => parseInt(b.date) - parseInt(a.date));

  const inflationMap = new Map<string, number>();
  if (inflationData && inflationData[1]) {
    inflationData[1].forEach(item => {
      if (item.value !== null) {
        inflationMap.set(item.date, item.value);
      }
    });
  }

  const current = validCpiData[0];
  const previous = validCpiData.length > 1 ? validCpiData[1] : undefined;

  const source: CPISource = {
    name: 'World Bank Open Data',
    endpoint: WORLD_BANK_BASE_URL,
    originalSource: 'International Monetary Fund, International Financial Statistics',
    url: 'https://data.worldbank.org/indicator/FP.CPI.TOTL?locations=KR',
  };

  const cpiResult: CPIResponse = {
    current: {
      date: current.date,
      value: Math.round((current.value ?? 0) * 100) / 100,
      baseYear: '2010=100',
      yoyChange: inflationMap.get(current.date),
    },
    source,
    fetchedAt: new Date().toISOString(),
    country: 'KR',
    countryName: 'South Korea',
  };

  if (previous && previous.value !== null) {
    cpiResult.previous = {
      date: previous.date,
      value: Math.round(previous.value * 100) / 100,
      baseYear: '2010=100',
      yoyChange: inflationMap.get(previous.date),
    };
  }

  // Add historical data
  if (periods > 0) {
    cpiResult.history = validCpiData.slice(0, periods + 1).map(item => ({
      date: item.date,
      value: Math.round((item.value ?? 0) * 100) / 100,
      baseYear: '2010=100',
      yoyChange: inflationMap.get(item.date),
    }));
  }

  return cpiResult;
}

/**
 * Fetch CPI data from IMF Data API
 * No authentication required, provides monthly data
 */
export async function fetchFromIMF(
  options: GetCPIOptions = {}
): Promise<CPIResponse> {
  // IMF uses SDMX format: Frequency.Country.Indicator
  const url = `${IMF_BASE_URL}/CompactData/CPI/M.KR.PCPI_IX`;

  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`IMF API error: ${response.status} ${response.statusText}`);
  }

  const data: IMFResponse = await response.json();

  if (!data.CompactData?.DataSet?.Series?.Obs) {
    throw new Error('No CPI data available from IMF');
  }

  // Handle both single observation and array of observations
  const obsArray = Array.isArray(data.CompactData.DataSet.Series.Obs)
    ? data.CompactData.DataSet.Series.Obs
    : [data.CompactData.DataSet.Series.Obs];

  // Sort by date descending (most recent first)
  const sortedObs = obsArray
    .filter(obs => obs['@OBS_VALUE'] !== undefined)
    .sort((a, b) => {
      const dateA = a['@TIME_PERIOD'];
      const dateB = b['@TIME_PERIOD'];
      return dateB.localeCompare(dateA);
    });

  if (sortedObs.length === 0) {
    throw new Error('No valid CPI observations from IMF');
  }

  const { periods = 12 } = options;
  const currentObs = sortedObs[0];
  const previousObs = sortedObs.length > 1 ? sortedObs[1] : undefined;

  const currentValue = parseFloat(currentObs['@OBS_VALUE']);
  const previousValue = previousObs ? parseFloat(previousObs['@OBS_VALUE']) : undefined;

  // Calculate changes
  const momChange = previousValue !== undefined
    ? ((currentValue - previousValue) / previousValue) * 100
    : undefined;

  const yoyIndex = 12;
  const yearAgoObs = sortedObs.length > yoyIndex ? sortedObs[yoyIndex] : undefined;
  const yoyChange = yearAgoObs
    ? ((currentValue - parseFloat(yearAgoObs['@OBS_VALUE'])) / parseFloat(yearAgoObs['@OBS_VALUE'])) * 100
    : undefined;

  // Convert IMF date format (YYYY-MM) to standard date
  const formatIMFDate = (period: string): string => {
    return `${period}-01`; // Convert YYYY-MM to YYYY-MM-01
  };

  const source: CPISource = {
    name: 'International Monetary Fund (IMF)',
    endpoint: IMF_BASE_URL,
    originalSource: 'Statistics Korea',
    url: 'https://data.imf.org/',
  };

  const cpiResult: CPIResponse = {
    current: {
      date: formatIMFDate(currentObs['@TIME_PERIOD']),
      value: Math.round(currentValue * 100) / 100,
      baseYear: '2010=100',
      momChange: momChange !== undefined ? Math.round(momChange * 100) / 100 : undefined,
      yoyChange: yoyChange !== undefined ? Math.round(yoyChange * 100) / 100 : undefined,
    },
    source,
    fetchedAt: new Date().toISOString(),
    country: 'KR',
    countryName: 'South Korea',
  };

  if (previousObs && previousValue !== undefined) {
    cpiResult.previous = {
      date: formatIMFDate(previousObs['@TIME_PERIOD']),
      value: Math.round(previousValue * 100) / 100,
      baseYear: '2010=100',
    };
  }

  // Add historical data
  if (periods > 0) {
    cpiResult.history = sortedObs.slice(0, periods + 1).map((obs, idx) => {
      const val = parseFloat(obs['@OBS_VALUE']);
      const prevObs = sortedObs[idx + 1];
      const prevVal = prevObs ? parseFloat(prevObs['@OBS_VALUE']) : undefined;
      const mom = prevVal !== undefined ? ((val - prevVal) / prevVal) * 100 : undefined;

      return {
        date: formatIMFDate(obs['@TIME_PERIOD']),
        value: Math.round(val * 100) / 100,
        baseYear: '2010=100',
        momChange: mom !== undefined ? Math.round(mom * 100) / 100 : undefined,
      };
    });
  }

  return cpiResult;
}

/**
 * Fetch CPI data with automatic fallback between sources
 * Priority: FRED (if API key provided) -> IMF -> World Bank
 */
export async function fetchCPIData(
  options: GetCPIOptions = {},
  fredApiKey?: string
): Promise<CPIResponse> {
  const errors: CPIError[] = [];

  // Try FRED first if API key is available
  if (fredApiKey) {
    try {
      return await fetchFromFRED(fredApiKey, options);
    } catch (error) {
      errors.push({
        code: 'FRED_ERROR',
        message: error instanceof Error ? error.message : 'FRED API failed',
        source: 'FRED',
      });
    }
  }

  // Try IMF (no auth required, monthly data)
  try {
    return await fetchFromIMF(options);
  } catch (error) {
    errors.push({
      code: 'IMF_ERROR',
      message: error instanceof Error ? error.message : 'IMF API failed',
      source: 'IMF',
    });
  }

  // Fall back to World Bank (no auth required, but annual only)
  try {
    return await fetchFromWorldBank(options);
  } catch (error) {
    errors.push({
      code: 'WORLD_BANK_ERROR',
      message: error instanceof Error ? error.message : 'World Bank API failed',
      source: 'World Bank',
    });
  }

  // All sources failed
  throw new Error(
    `Failed to fetch CPI data from all sources. Errors: ${JSON.stringify(errors)}`
  );
}
