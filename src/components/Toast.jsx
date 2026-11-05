import { AlertCircle, Check } from 'lucide-react';

export default function Toast({ toast }) {
  if (!toast) return null;
  return (
    <div className={`toast toast-${toast.type || 'success'}`} key={toast.id} role="status">
      <span className="toast-icon">
        {toast.type === 'error' ? <AlertCircle size={17} /> : <Check size={17} />}
      </span>
      <span>{toast.message}</span>
    </div>
  );
}
