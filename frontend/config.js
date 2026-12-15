window.AURA_CONFIG = {
    COGNITO_DOMAIN: 'Your-Cognito-Domain',
    CLIENT_ID: 'Your-client-Id',
    REDIRECT_URI: `${window.location.origin}/home.html`,
    LOGOUT_URI: `${window.location.origin}/index.html`,
    API_BASE_URL: 'Your-ApiGateway-Invoke-URL',
    SCOPES: 'email openid profile'
};
