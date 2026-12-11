// Provider metadata only. Never include prompts, API keys or upstream error text in responses.
export function describeGeminiFailure(status) {
  if (status === 400) return { errorCode: 'CODY_PROVIDER_REQUEST_INVALID', message: 'تعذّر إرسال السؤال. جرّب تاني بعد شوية.' };
  if (status === 404) return { errorCode: 'CODY_MODEL_UNAVAILABLE', message: 'كودي مش متاح حاليًا. جرّب تاني بعد شوية.' };
  if (status === 402) return { errorCode: 'CODY_PROVIDER_BILLING_REQUIRED', message: 'كودي مش متاح حاليًا. جرّب تاني بعد شوية.' };
  if ([408, 500, 502, 503, 504].includes(status)) return { errorCode: 'CODY_PROVIDER_TEMPORARY', message: 'كودي مش متاح مؤقتًا. سؤالك محفوظ، وينفع تحاول تاني بعد شوية.' };
  return { errorCode: 'CODY_PROVIDER_REJECTED', message: 'كودي مش قادر يرد على السؤال ده دلوقتي. جرّب سؤال تاني أو حاول بعد شوية.' };
}
