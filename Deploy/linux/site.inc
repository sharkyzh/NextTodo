root /opt/nexttodo/app/frontend;
client_max_body_size 12m;

location ~ ^/(?:api(?:/|$)|\.well-known/oauth-(?:authorization-server|protected-resource(?:/api/mcp)?)$) {
    proxy_pass http://$nexttodo_api;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}

location = /mcp/authorize {
    add_header Content-Security-Policy "frame-ancestors 'none'" always;
    try_files /index.html =404;
}

location / {
    try_files $uri $uri/ /index.html;
}
