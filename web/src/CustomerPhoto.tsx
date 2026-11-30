import { useState } from 'react';
import { Image, LoaderCircle, Sparkles } from 'lucide-react';
import { ApiError, analyzePhoto, errorMessage, type VisionAnalysis } from './api';
import { useCustomerPhotoEffect } from './hooks/useSiteSightEffects';

export function CustomerPhoto({
  id,
  token,
  onExpired,
}: {
  id: string;
  token?: string;
  onExpired?: () => void;
}) {
  const [visible, setVisible] = useState(false);
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [photo, setPhoto] = useState<Blob>();
  const [analysis, setAnalysis] = useState<VisionAnalysis>();
  const [analyzing, setAnalyzing] = useState(false);
  useCustomerPhotoEffect({
    id,
    token,
    visible,
    onExpired,
    setLoading,
    setError,
    setUrl,
    setPhoto,
    setAnalysis,
  });

  async function runAnalysis() {
    if (!photo || analyzing) return;
    setAnalyzing(true);
    setError('');
    try {
      setAnalysis(await analyzePhoto(id, photo));
    } catch (cause) {
      if (cause instanceof ApiError && [401, 403].includes(cause.status)) onExpired?.();
      else setError(errorMessage(cause));
    } finally {
      setAnalyzing(false);
    }
  }

  return (
    <div className="customer-photo">
      <button
        type="button"
        className="button secondary small-button"
        onClick={() => {
          setVisible(!visible);
          setUrl('');
          setError('');
          setPhoto(undefined);
          setAnalysis(undefined);
        }}
        aria-expanded={visible}
      >
        <Image size={15} /> {visible ? 'Hide photo' : 'View attached photo'}
      </button>
      {visible && (
        <>
          {loading && (
            <p role="status">
              <LoaderCircle className="spin" size={17} /> Loading photo from Firebase Storage…
            </p>
          )}
          {error && (
            <p className="notice error" role="alert">
              {error}
            </p>
          )}
          {url && !error && (
            <>
              <img
                src={url}
                alt="Customer’s attached service request photo"
                onError={() => setError('This photo could not be displayed.')}
              />
              <button
                type="button"
                className="button secondary small-button"
                onClick={() => void runAnalysis()}
                disabled={!photo || analyzing}
              >
                {analyzing ? (
                  <>
                    <LoaderCircle className="spin" size={15} /> Diagnosing with Gemini…
                  </>
                ) : (
                  <>
                    <Sparkles size={15} /> Diagnose with Gemini Multimodal
                  </>
                )}
              </button>
              {analysis && (
                <div className="photo-analysis" role="status">
                  <strong>Gemini Multimodal Review Suggestion</strong>
                  <dl>
                    <div>
                      <dt>Equipment</dt>
                      <dd>{analysis.equipment}</dd>
                    </div>
                    <div>
                      <dt>Possible issue</dt>
                      <dd>{analysis.issue}</dd>
                    </div>
                    <div>
                      <dt>Uncertainty</dt>
                      <dd>{analysis.uncertainty}</dd>
                    </div>
                  </dl>
                  <ul>
                    {analysis.recommended_actions.map((action) => (
                      <li key={action}>{action}</li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
