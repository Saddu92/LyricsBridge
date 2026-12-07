export function classifyApiError(error) {

    const statusValue =
        error?.status ??
        error?.statusCode ??
        error?.response?.status ??
        (/^\d+$/.test(String(error?.code || ""))
            ? error.code
            : null);

    const parsedStatus =
        statusValue === null ||
        statusValue === undefined ||
        statusValue === ""
            ? Number.NaN
            : Number(statusValue);
    const status = Number.isFinite(parsedStatus)
        ? parsedStatus
        : null;

    const message = [
        error?.message,
        error?.code,
        error?.providerCode,
        error?.name,
        error?.error?.status
    ].filter(Boolean).join(" ").toLowerCase();

    let code = "UNKNOWN_ERROR";
    let reason = "Unexpected provider error";

    if (
        status === 402 ||
        /billing|credit limit|payment required|insufficient funds/
            .test(message)
    ) {
        code = "BILLING_LIMIT";
        reason = "API billing or credit limit reached";
    }

    else if (
        /quota|resource[_ ]exhausted|daily.?limit.?exceeded|insufficient_quota/
            .test(message)
    ) {
        code = "QUOTA_EXHAUSTED";
        reason = "API quota or resource limit reached";
    }

    else if (
        status === 429 ||
        /rate.?limit|too many requests|user.?rate.?limit/
            .test(message)
    ) {
        code = "RATE_LIMITED";
        reason = "API rate limit reached";
    }

    else if (
        error?.code === "MISSING_API_KEY" ||
        /api[_ ]key.{0,40}(missing|not configured|must be set|must be provided)|missing api[_ ]key/
            .test(message)
    ) {
        code = "MISSING_API_KEY";
        reason = "Provider API key is not configured";
    }

    else if (
        status === 401 ||
        /api[_ ]key[_ ]invalid|api key not valid|unauthenticated|missing api key|api key missing|key not configured/
            .test(message)
    ) {
        code = "INVALID_API_KEY";
        reason = "API key invalid or expired";
    }

    else if (status === 403) {
        code = "ACCESS_DENIED";
        reason = "Provider access denied";
    }

    else if (status === 404) {
        code = "MODEL_NOT_FOUND";
        reason = "Requested model or resource unavailable";
    }

    else if (error?.code === "CIRCUIT_OPEN") {
        code = "CIRCUIT_OPEN";
        reason = "Provider temporarily disabled";
    }

    else if (
        error?.code === "ALIGNMENT_VALIDATION_FAILED" ||
        error?.code === "AI_RESPONSE_INVALID" ||
        /incomplete translation|invalid alignment|empty alignment response|invalid ai response/
            .test(message)
    ) {
        code = "AI_RESPONSE_INVALID";
        reason = "Provider returned malformed or incomplete AI output";
    }

    else if (error instanceof SyntaxError) {
        code = "INVALID_JSON";
        reason = "Provider returned invalid JSON";
    }

    else if (
        status === 408 ||
        /timeout|timed out|abort|etimedout|econnaborted/
            .test(message)
    ) {
        code = "TIMEOUT";
        reason = "Provider request timed out";
    }

    else if (
        /fetch failed|econnreset|econnrefused|enotfound|eai_again|network/
            .test(message)
    ) {
        code = "NETWORK_ERROR";
        reason = "Provider network connection failed";
    }

    else if (status >= 500 && status <= 599) {
        code = "PROVIDER_UNAVAILABLE";
        reason = "Provider server unavailable";
    }

    else if (status === 400) {
        code = "INVALID_REQUEST";
        reason = "Provider rejected the request";
    }

    return {
        code,
        reason,
        status
    };
}


export function logApiError(
    operation,
    provider,
    error
) {

    const diagnostic = classifyApiError(error);

    console.error(
        `[${operation}] FAILED | ${provider}` +
        ` | Code: ${diagnostic.code}` +
        ` | HTTP: ${diagnostic.status ?? "N/A"}` +
        ` | Reason: ${diagnostic.reason}`
    );

    return diagnostic;
}