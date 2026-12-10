<?php
// One-time runner: creates the MAN TGE for sale page and reports what theme
// 1.3.0-nbm changed. POST with the token whose SHA-256 is below; prints JSON, then
// deletes itself. Anything else gets a 404.
$nbm_token_hash = '5f67d1e0b230ce9c4507fb17e76d0db37422a730f67e2ca4e1e193e258532c2a';
if ( 'POST' !== ( $_SERVER['REQUEST_METHOD'] ?? '' ) || ! isset( $_POST['t'] ) || ! hash_equals( $nbm_token_hash, hash( 'sha256', (string) $_POST['t'] ) ) ) {
    http_response_code( 404 );
    exit;
}
define( 'WP_USE_THEMES', false );
require dirname( __DIR__, 3 ) . '/wp-load.php';

$out = array( 'theme' => wp_get_theme()->get( 'Version' ) );

// 1. The MAN TGE for sale page.
$page = get_page_by_path( 'man-tge-for-sale' );
if ( ! $page ) {
    $id = wp_insert_post( array(
        'post_type' => 'page', 'post_status' => 'publish', 'post_name' => 'man-tge-for-sale',
        'post_title' => 'MAN TGE for Sale', 'post_content' => '', 'comment_status' => 'closed',
    ), true );
    if ( is_wp_error( $id ) ) {
        $out['page_error'] = $id->get_error_message();
    } else {
        update_post_meta( $id, '_wp_page_template', 'template-man-tge.php' );
        update_post_meta( $id, '_yoast_wpseo_title', 'MAN TGE for Sale | New & Used MAN TGE Vans | Steadplan' );
        update_post_meta( $id, '_yoast_wpseo_metadesc', "MAN TGE vans for sale from one of the UK's leading MAN TGE dealers. Panel vans, crew vans, tippers, Lutons and 4x4s in stock at Steadplan Leeds, Burnley and Rochdale." );
        update_post_meta( $id, '_yoast_wpseo_focuskw', 'MAN TGE for sale' );
        update_post_meta( $id, '_yoast_wpseo_meta-robots-noindex', '2' );
        $out['page_created'] = get_permalink( $id );
    }
} else {
    $out['page_exists'] = get_permalink( $page );
}

// 2. Van address migration (runs on the first request after the theme update).
$out['slugs'] = get_option( 'nbm_vehicle_slugs_v1_result' );
$out['slugs_done'] = get_option( 'nbm_vehicle_slugs_v1' );
$sample = get_posts( array( 'post_type' => 'vehicle', 'post_status' => 'publish', 'numberposts' => 4 ) );
$out['sample_vans'] = array_map( function ( $p ) { return get_permalink( $p ); }, $sample );
$out['vans_live'] = (int) wp_count_posts( 'vehicle' )->publish;

if ( function_exists( 'nbm_purge_page_cache' ) ) { nbm_purge_page_cache(); }
header( 'Content-Type: application/json' );
header( 'Cache-Control: no-store' );
header( 'X-LiteSpeed-Cache-Control: no-cache' );
echo wp_json_encode( $out, JSON_UNESCAPED_SLASHES );
@unlink( __FILE__ );
