
import React, { useState, useEffect, useMemo } from 'react';
import { GoogleGenAI } from '@google/genai';
import { Settings, ApiKeySource } from '../types';

export function useSettings() {
  const [settings, setSettings] = useState<Settings>(() => {
    try {
      const storedSettings = localStorage.getItem('appSettings');
      if (storedSettings) {
        const parsed = JSON.parse(storedSettings);
        // Basic validation
        if (parsed.apiKeySource && typeof parsed.customApiKey === 'string') {
          return parsed;
        }
      }
    } catch (error) {
      console.error("Failed to parse settings from localStorage", error);
    }
    return {
      apiKeySource: ApiKeySource.DEFAULT,
      customApiKey: '',
    };
  });

  useEffect(() => {
    try {
      localStorage.setItem('appSettings', JSON.stringify(settings));
    } catch (error) {
      console.error("Failed to save settings to localStorage", error);
    }
  }, [settings]);

  const setApiKeySource = (source: ApiKeySource) => {
    setSettings(prev => ({ ...prev, apiKeySource: source }));
  };

  const setCustomApiKey = (key: string) => {
    setSettings(prev => ({ ...prev, customApiKey: key }));
  };
  
  const effectiveApiKey = useMemo(() => {
    return settings.apiKeySource === ApiKeySource.CUSTOM
      ? settings.customApiKey
      : process.env.API_KEY;
  }, [settings.apiKeySource, settings.customApiKey]);
  
  const isKeyConfigured = useMemo(() => {
      if (settings.apiKeySource === ApiKeySource.DEFAULT) {
          return !!process.env.API_KEY;
      }
      return !!settings.customApiKey;
  }, [settings]);

  const geminiService = useMemo(() => {
    if (!effectiveApiKey) {
      return null;
    }
    try {
      return new GoogleGenAI({ apiKey: effectiveApiKey });
    } catch (error) {
      console.error("Failed to initialize Gemini AI Client:", error);
      return null;
    }
  }, [effectiveApiKey]);

  return {
    settings,
    setApiKeySource,
    setCustomApiKey,
    effectiveApiKey,
    isKeyConfigured,
    geminiService,
  };
}
