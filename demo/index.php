<?php
/**
 * Local demo wrapper for the generic Adminer theme.
 *
 * Run the workflow or provision MariaDB with demo/schema.sql, copy the built
 * adminer.js/adminer.css plus upstream adminer.php beside this file, then run:
 *   php -S 127.0.0.1:8081 -t demo
 */

if (!isset($_GET['username'])) {
    $_GET['username'] = 'adminer_demo';
}
if (!isset($_GET['server'])) {
    $_GET['server'] = '127.0.0.1';
}

function adminer_object()
{
    return new class extends \Adminer\Adminer {
        public function credentials()
        {
            return ['127.0.0.1', 'adminer_demo', 'adminer_demo'];
        }

        public function login($login, $password)
        {
            return $login === 'adminer_demo';
        }

        public function loginForm(): void
        {
            parent::loginForm();
            if (isset($_GET['noautologin'])) {
                return;
            }
            echo \Adminer\script(
                "var f=document.querySelector('form[method=post]');"
                . "if(f&&!sessionStorage.getItem('adminer_theme_demo_autologin')){"
                . "sessionStorage.setItem('adminer_theme_demo_autologin','1');f.submit();}"
            );
        }

        public function head($dark = null)
        {
            $script = __DIR__ . '/adminer.js';
            $version = is_file($script) ? (string) filemtime($script) : '1';
            echo \Adminer\script_src('adminer.js?v=' . rawurlencode($version), true);
            return true;
        }
    };
}

require __DIR__ . '/adminer.php';
