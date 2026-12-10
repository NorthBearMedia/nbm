<?php
// One-time runner: adds "MAN TGE" to the main menu after Showroom. POST with the token
// whose SHA-256 is below; prints JSON, then deletes itself. Anything else gets a 404.
$nbm_token_hash = '443b122a97d0127f131b0159d1fe84e75218b674989e3ab393bcf7e0168b4a75';
if ( 'POST' !== ( $_SERVER['REQUEST_METHOD'] ?? '' ) || ! isset( $_POST['t'] ) || ! hash_equals( $nbm_token_hash, hash( 'sha256', (string) $_POST['t'] ) ) ) {
    http_response_code( 404 );
    exit;
}
define( 'WP_USE_THEMES', false );
require dirname( __DIR__, 3 ) . '/wp-load.php';
global $wpdb;
$out  = array( 'theme' => wp_get_theme()->get( 'Version' ) );
$page = get_page_by_path( 'man-tge-for-sale' );
$menu = wp_get_object_terms( 717, 'nav_menu', array( 'fields' => 'ids' ) ); // 717 = Showroom
$menu_id = ( ! is_wp_error( $menu ) && $menu ) ? (int) $menu[0] : 0;
if ( ! $page || ! $menu_id ) {
    $out['error'] = ! $page ? 'MAN TGE page not found' : 'menu holding Showroom not found';
} else {
    $items = wp_get_nav_menu_items( $menu_id );
    foreach ( $items as $it ) {
        if ( 'page' === $it->object && (int) $it->object_id === (int) $page->ID ) { $out['already_there'] = $it->ID; }
    }
    if ( empty( $out['already_there'] ) ) {
        $after = (int) get_post_field( 'menu_order', 717 );
        foreach ( $items as $it ) { // make room straight after Showroom
            if ( (int) $it->menu_order > $after ) {
                $wpdb->update( $wpdb->posts, array( 'menu_order' => (int) $it->menu_order + 1 ), array( 'ID' => $it->ID ) );
                clean_post_cache( $it->ID );
            }
        }
        $new = wp_update_nav_menu_item( $menu_id, 0, array(
            'menu-item-title'     => 'MAN TGE',
            'menu-item-object'    => 'page',
            'menu-item-object-id' => $page->ID,
            'menu-item-type'      => 'post_type',
            'menu-item-status'    => 'publish',
            'menu-item-position'  => $after + 1,
            'menu-item-parent-id' => 0,
        ) );
        $out['added'] = is_wp_error( $new ) ? 'ERROR ' . $new->get_error_message() : $new;
    }
    $out['menu'] = array_map( function ( $i ) { return $i->menu_order . ' ' . $i->title; }, wp_get_nav_menu_items( $menu_id ) );
}
if ( function_exists( 'nbm_purge_page_cache' ) ) { nbm_purge_page_cache(); }
header( 'Content-Type: application/json' );
header( 'Cache-Control: no-store' );
header( 'X-LiteSpeed-Cache-Control: no-cache' );
echo wp_json_encode( $out, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE );
@unlink( __FILE__ );
