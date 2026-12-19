root /opt/nexttodo/app/frontend;
client_max_body_size 12m;

location ~ ^/api(?:/|$) {
    proxy_pass http://$nexttodo_api;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}

location / {
    try_files $uri $uri/ /index.html;
}
