<?php
// Static SQLite demo wrapper for the generic Adminer theme.

if (!isset($_GET['sqlite'])) {
    $_GET['sqlite'] = '';
}
$_GET['db'] = 'demo.sqlite';

function adminer_object()
{
    return new class extends \Adminer\Adminer {
        public function credentials()
        {
            return ['', '', ''];
        }

        public function login($login, $password)
        {
            return true;
        }

        public function loginForm(): void
        {
            parent::loginForm();
            echo \Adminer\script(
                "var f=document.querySelector('form[method=post]');"
                . "if(f&&!sessionStorage.getItem('adminer_theme_demo_autologin')){"
                . "sessionStorage.setItem('adminer_theme_demo_autologin','1');f.submit();}"
            );
        }

        // The php-wasm service worker is the web server here; stop Adminer from
        // registering its own offline worker or replacing the theme's worker.
        public function serviceWorker(): void
        {
        }

        public function verifyVersion(): bool
        {
            return false;
        }

        public function head($dark = null)
        {
            $shimVersion = crc32((string) file_get_contents(__DIR__ . '/demo-shim.js'));
            $jsVersion = crc32((string) file_get_contents(__DIR__ . '/adminer.js'));
            echo \Adminer\script(
                'window.AdminerThemeConfig = { brand: { title: "Adminer", subtitle: "Static SQLite demo" } };'
            );
            echo \Adminer\script_src('demo-shim.js?v=' . $shimVersion);
            echo \Adminer\script_src('adminer.js?v=' . $jsVersion, true);
            return true;
        }
    };
}

require __DIR__ . '/adminer.php';
