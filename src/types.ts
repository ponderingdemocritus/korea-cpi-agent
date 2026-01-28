/**
 * South Korea CPI Data Types
 */

export interface CPIDataPoint {
  /** The date of the CPI measurement (YYYY-MM-DD or YYYY) */
  date: string;
  /** The CPI index value */
  value: number;
  /** The base year for the index (e.g., "2015=100") */
  baseYear: string;
  /** Year-over-year change in percentage (if available) */
  yoyChange?: number;
  /** Month-over-month change in percentage (if available) */
  momChange?: number;
}

export interface CPIResponse {
  /** Current or latest CPI data point */
  current: CPIDataPoint;
  /** Previous period CPI data point for comparison */
  previous?: CPIDataPoint;
  /** Historical data points if requested */
  history?: CPIDataPoint[];
  /** Data source attribution */
  source: CPISource;
  /** ISO timestamp of when data was fetched */
  fetchedAt: string;
  /** Country code */
  country: 'KR';
  /** Country name */
  countryName: 'South Korea';
}

export interface CPISource {
  /** Name of the data provider */
  name: string;
  /** API or data endpoint used */
  endpoint: string;
  /** Original data source (e.g., "Statistics Korea via OECD") */
  originalSource: string;
  /** URL for more information */
  url: string;
}

export interface FREDObservation {
  realtime_start: string;
  realtime_end: string;
  date: string;
  value: string;
}

export interface FREDResponse {
  observations: FREDObservation[];
  units: string;
  count: number;
}

export interface WorldBankIndicator {
  indicator: { id: string; value: string };
  country: { id: string; value: string };
  countryiso3code: string;
  date: string;
  value: number | null;
  unit: string;
  obs_status: string;
  decimal: number;
}

export type WorldBankResponse = [
  { page: number; pages: number; per_page: number; total: number },
  WorldBankIndicator[]
];

export interface IMFObservation {
  '@TIME_PERIOD': string;
  '@OBS_VALUE': string;
}

export interface IMFSeries {
  '@FREQ': string;
  '@REF_AREA': string;
  '@INDICATOR': string;
  Obs: IMFObservation | IMFObservation[];
}

export interface IMFResponse {
  CompactData: {
    DataSet: {
      Series: IMFSeries;
    };
  };
}

export type CPIFrequency = 'monthly' | 'annual';

export interface GetCPIOptions {
  /** Number of historical periods to include (default: 0) */
  periods?: number;
  /** Data frequency (default: monthly) */
  frequency?: CPIFrequency;
  /** Start date for historical data (YYYY-MM-DD or YYYY-MM) */
  startDate?: string;
  /** End date for historical data (YYYY-MM-DD or YYYY-MM) */
  endDate?: string;
}

export interface CPIError {
  code: string;
  message: string;
  source?: string;
}
