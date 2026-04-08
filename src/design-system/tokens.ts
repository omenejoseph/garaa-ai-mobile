export type AppColors = {
  background: string;
  surface: string;
  surfaceAlt: string;
  textPrimary: string;
  textSecondary: string;
  border: string;
  brand: string;
  accent: string;
  success: string;
  danger: string;
};

export const appThemes: Record<'light' | 'dark', AppColors> = {
  light: {
    background: '#F7F8FC',
    surface: '#FFFFFF',
    surfaceAlt: '#EEF2FF',
    textPrimary: '#0F1117',
    textSecondary: '#5E657A',
    border: '#E5E9F2',
    brand: '#F5C842',
    accent: '#3DD8C2',
    success: '#2E9B5E',
    danger: '#D84A4A',
  },
  dark: {
    background: '#0B0F17',
    surface: '#121827',
    surfaceAlt: '#1A2233',
    textPrimary: '#F5F7FF',
    textSecondary: '#9DA9C2',
    border: '#25324A',
    brand: '#F5C842',
    accent: '#3DD8C2',
    success: '#57D68D',
    danger: '#FF6B6B',
  },
};

export const spacing = {
  xs: 6,
  sm: 10,
  md: 16,
  lg: 24,
  xl: 32,
};

export const radius = {
  sm: 10,
  md: 14,
  lg: 20,
  full: 999,
};
