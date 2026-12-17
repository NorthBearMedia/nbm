# .htaccess changes made with theme 1.5.0-nbm (17 Dec 2026)

Applied on the server by `nbm-private-files/htaccess150.php` (outside public_html), which first
copied the original to `nbm-private-files/htaccess-2026-12-17-before-1.5.0.bak`. The live
.htaccess also holds the old Holdens SetEnv API settings, so it is never copied into this repo;
only the blocks NBM added or changed are recorded here.

To undo: copy the backup back over `public_html/.htaccess`, then clear the cache.

## Added at the top

```
# BEGIN NBM LiteSpeed cache (1.5.0)
<IfModule LiteSpeed>
CacheLookup on
RewriteEngine on
RewriteRule .* - [E=Cache-Control:no-autoflush]
RewriteCond %{HTTP_COOKIE} wordpress_logged_in_ [NC]
RewriteRule .* - [E=Cache-Control:no-cache]
</IfModule>
# END NBM LiteSpeed cache

# NBM 1.5.0: HSTS
<IfModule mod_headers.c>
Header always set Strict-Transport-Security "max-age=31536000"
</IfModule>
```

## Replaced (the http to https rule)

Before:
```
RewriteCond %{HTTPS} off
RewriteRule ^(.*)$ https://%{HTTP_HOST}%{REQUEST_URI} [L,R=301]
```
After:
```
# NBM 1.5.0: one 301 to the https bare domain for http and for www.
RewriteCond %{HTTPS} off [OR]
RewriteCond %{HTTP_HOST} ^www\. [NC]
RewriteRule ^(.*)$ https://steadplan.co.uk%{REQUEST_URI} [L,R=301]
```
(Hostinger's own HTTPS redirect still answers plain http first, so http://www takes two 301s:
to https://www, then to the bare domain.)

## Added at the end

```
# NBM 1.5.0: xmlrpc.php blocked
<Files "xmlrpc.php">
<IfModule mod_authz_core.c>
	Require all denied
</IfModule>
<IfModule !mod_authz_core.c>
	Order deny,allow
	Deny from all
</IfModule>
</Files>
```
