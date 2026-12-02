FROM php:8.3-fpm-alpine

RUN docker-php-ext-install pdo_mysql \
    && printf '\nclear_env = no\n' >> /usr/local/etc/php-fpm.d/www.conf

WORKDIR /var/www/app
COPY --chown=www-data:www-data config/database.php config/helpers.php ./config/
COPY --chown=www-data:www-data public/api/ ./public/api/
COPY docker/php.ini /usr/local/etc/php/conf.d/zz-lostfound.ini

USER www-data

EXPOSE 9000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD php -r 'new PDO("mysql:host=".getenv("DB_HOST").";port=".getenv("DB_PORT").";dbname=".getenv("DB_NAME").";charset=utf8mb4", getenv("DB_USER"), getenv("DB_PASS"), [PDO::ATTR_TIMEOUT => 3]);' || exit 1

CMD ["php-fpm", "-F"]
