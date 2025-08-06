
import React from 'react';
import { Settings, ApiKeySource } from '../types';
import Modal from './ui/Modal';
import Button from './ui/Button';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: Settings;
  setApiKeySource: (source: ApiKeySource) => void;
  setCustomApiKey: (key: string) => void;
  isKeyConfigured: boolean;
}

const SettingsModal: React.FC<SettingsModalProps> = ({ isOpen, onClose, settings, setApiKeySource, setCustomApiKey, isKeyConfigured }) => {
  const isCustomKeySelected = settings.apiKeySource === ApiKeySource.CUSTOM;

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Thiết lập">
      <div className="space-y-6">
        <div>
          <h3 className="text-lg font-medium text-gray-300 mb-3">Nguồn Khóa API</h3>
          <div className="space-y-3">
            <label className="flex items-center p-4 bg-gray-700 rounded-lg cursor-pointer hover:bg-gray-600 transition-colors">
              <input
                type="radio"
                name="apiKeySource"
                className="h-5 w-5 text-indigo-500 bg-gray-900 border-gray-600 focus:ring-indigo-500 focus:ring-offset-gray-800"
                checked={settings.apiKeySource === ApiKeySource.DEFAULT}
                onChange={() => setApiKeySource(ApiKeySource.DEFAULT)}
              />
              <span className="ml-4 text-white">Dùng khóa Gemini mặc định</span>
            </label>
            <label className="flex items-center p-4 bg-gray-700 rounded-lg cursor-pointer hover:bg-gray-600 transition-colors">
              <input
                type="radio"
                name="apiKeySource"
                className="h-5 w-5 text-indigo-500 bg-gray-900 border-gray-600 focus:ring-indigo-500 focus:ring-offset-gray-800"
                checked={isCustomKeySelected}
                onChange={() => setApiKeySource(ApiKeySource.CUSTOM)}
              />
              <span className="ml-4 text-white">Dùng khóa API riêng</span>
            </label>
          </div>
        </div>

        <div>
          <label htmlFor="custom-api-key" className="block text-lg font-medium text-gray-300 mb-2">
            Khóa API tùy chỉnh
          </label>
          <input
            id="custom-api-key"
            type="password"
            placeholder={isCustomKeySelected ? "Nhập khóa API của bạn ở đây" : "Bị vô hiệu hóa"}
            value={settings.customApiKey}
            onChange={(e) => setCustomApiKey(e.target.value)}
            disabled={!isCustomKeySelected}
            className="w-full px-4 py-3 bg-gray-900 border-2 border-gray-600 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 transition-all disabled:bg-gray-700 disabled:text-gray-500 disabled:cursor-not-allowed"
          />
        </div>

        <div className="pt-2">
           {!isKeyConfigured && (
             <div className="text-yellow-400 text-sm bg-yellow-900/50 p-3 rounded-lg mb-4">
                Chưa có khóa API nào được cấu hình. Vui lòng cung cấp khóa API tùy chỉnh hoặc đảm bảo khóa mặc định được thiết lập.
             </div>
           )}
           <Button onClick={onClose}>
             Đóng
           </Button>
        </div>
      </div>
    </Modal>
  );
};

export default SettingsModal;
