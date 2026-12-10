<?php
// One-time runner for the 10 Dec site check. POST with the token whose SHA-256 is
// below; prints JSON, then deletes itself. Anything else gets a 404.
$nbm_token_hash = '6bde88cb7ed62ed79f86aba1cb9448270734d2dbea60b5057b8e0d9bce83442a';
if ( 'POST' !== ( $_SERVER['REQUEST_METHOD'] ?? '' ) || ! isset( $_POST['t'] ) || ! hash_equals( $nbm_token_hash, hash( 'sha256', (string) $_POST['t'] ) ) ) {
    http_response_code( 404 );
    exit;
}
define( 'WP_USE_THEMES', false );
require dirname( __DIR__, 3 ) . '/wp-load.php';
global $wpdb;
$out = array( 'theme' => wp_get_theme()->get( 'Version' ), 'alt_set' => array(), 'alt_not_found' => array() );

// 1. Photo descriptions, found by file name (the URL lookup missed resized originals).
$alts = array(
    'MicrosoftTeams-image-11' => 'Steadplan MAN truck raised on a lift in the service workshop',
    'SV-7087_p'               => 'White MAN TGE van in customer livery at Steadplan',
    'SV-7088_post'            => 'MAN TGE vans in customer liveries, including a green Polyflor van',
    'SV-7187_post'            => 'MAN TGE van outside the MAN Truck & Bus Steadplan Limited building',
    'SV-7196_p'               => 'Dashboard and steering wheel of a MAN TGE van',
    'SV-7397_post'            => "Driver's cab and dashboard of a MAN truck",
    'Dascher'                 => 'Dachser logo, a Steadplan fleet customer',
    'ADD-Express-Logo'        => 'ADD Express logo, a Steadplan fleet customer',
);
foreach ( $alts as $name => $alt ) {
    $ids = $wpdb->get_col( $wpdb->prepare(
        "SELECT post_id FROM {$wpdb->postmeta} WHERE meta_key = '_wp_attached_file' AND meta_value LIKE %s",
        '%/' . $wpdb->esc_like( $name ) . '%'
    ) );
    if ( ! $ids ) { $out['alt_not_found'][] = $name; continue; }
    foreach ( $ids as $aid ) {
        if ( '' === trim( (string) get_post_meta( $aid, '_wp_attachment_image_alt', true ) ) ) {
            update_post_meta( $aid, '_wp_attachment_image_alt', $alt );
            $out['alt_set'][] = $name . ' #' . $aid;
        }
    }
}

// 2. Internal menu links without a trailing slash each cost a redirect.
$out['menu_fixed'] = array();
$items = get_posts( array( 'post_type' => 'nav_menu_item', 'numberposts' => -1, 'post_status' => 'any' ) );
foreach ( $items as $it ) {
    $url = get_post_meta( $it->ID, '_menu_item_url', true );
    if ( ! $url ) { continue; }
    if ( preg_match( '#^(https://steadplan\.co\.uk)?/[a-z0-9-]+(/[a-z0-9-]+)*$#i', $url ) ) {
        update_post_meta( $it->ID, '_menu_item_url', $url . '/' );
        $out['menu_fixed'][] = $url . ' -> ' . $url . '/';
    }
}

// 3. Homepage hero buttons (custom fields) point at /showroom, /maintenance, /conversions.
$out['buttons_fixed'] = array();
$rows = $wpdb->get_results( "SELECT meta_id, post_id, meta_key, meta_value FROM {$wpdb->postmeta} WHERE meta_key LIKE '%button_link' AND meta_key NOT LIKE '\_%'" );
foreach ( $rows as $r ) {
    if ( preg_match( '#^(https://steadplan\.co\.uk)?/[a-z0-9-]+(/[a-z0-9-]+)*$#i', $r->meta_value ) ) {
        update_post_meta( $r->post_id, $r->meta_key, $r->meta_value . '/', $r->meta_value );
        $out['buttons_fixed'][] = $r->post_id . ' ' . $r->meta_key . ': ' . $r->meta_value . ' -> ' . $r->meta_value . '/';
    }
}

// 4. Homepage and promo videos: from this plugin's media/ folder into uploads/nbm-video/.
$up  = wp_upload_dir();
$dst = trailingslashit( $up['basedir'] ) . 'nbm-video';
wp_mkdir_p( $dst );
$out['video'] = array();
foreach ( (array) glob( __DIR__ . '/media/*' ) as $src ) {
    if ( ! preg_match( '/\.(mp4|jpg)$/', $src ) ) { continue; }
    $to = $dst . '/' . basename( $src );
    $ok = @rename( $src, $to ) || ( @copy( $src, $to ) && @unlink( $src ) );
    clearstatcache();
    $out['video'][ basename( $src ) ] = ( $ok && file_exists( $to ) ) ? filesize( $to ) : 'FAILED';
}
@rmdir( __DIR__ . '/media' );
$out['video_url'] = trailingslashit( $up['baseurl'] ) . 'nbm-video/';

if ( function_exists( 'nbm_purge_page_cache' ) ) { nbm_purge_page_cache(); }
header( 'Content-Type: application/json' );
header( 'Cache-Control: no-store' );
header( 'X-LiteSpeed-Cache-Control: no-cache' );
echo wp_json_encode( $out, JSON_UNESCAPED_SLASHES );
@unlink( __FILE__ );
