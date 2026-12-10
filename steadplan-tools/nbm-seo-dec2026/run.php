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


// 3. Descriptions for site photos that had none (written from the photos themselves).
$nbm_alts = array(
    "2023/09/FU2A1197.jpg" => "MAN TGE 3.180 badge on the back of a dark grey van",
    "2023/09/FU2A1371-1.jpg" => "Black leather crew bench with green diamond stitching in a MAN TGE crew van",
    "2023/09/Fleet-Sales-Image.jpg" => "Five new MAN trucks lined up for a fleet delivery",
    "2023/09/MAN-TGE-Edstrom-1.jpg" => "MAN TGE van fitted with Edstrom racking, drawers and green parts bins",
    "2023/09/MAN-TGE-Edstrom-3-1.jpg" => "Edstrom racking and parts storage fitted inside a MAN TGE van",
    "2023/09/MAN-TGE-crew-2.jpg" => "Second-row seats with green trim in a MAN TGE crew van",
    "2023/09/Maintence_3.png" => "Steadplan technician working under the bonnet in the workshop",
    "2023/09/MicrosoftTeams-image-11.jpg" => "Steadplan MAN truck raised on a lift in the service workshop",
    "2023/09/MicrosoftTeams-image-7.jpg" => "MAN TGE van and a Dachser lorry being serviced in the Steadplan workshop",
    "2023/09/SV-7087_p.jpg" => "White MAN TGE van in customer livery at Steadplan",
    "2023/09/SV-7088_post.jpg" => "MAN TGE vans in customer liveries, including a green Polyflor van",
    "2023/09/SV-7187_post.jpg" => "MAN TGE van outside the MAN Truck & Bus Steadplan Limited building",
    "2023/09/SV-7196_p.jpg" => "Dashboard and steering wheel of a MAN TGE van",
    "2023/09/SV-7397_post.jpg" => "Driver's cab and dashboard of a MAN truck",
    "2023/09/SVH-vans-4-1.jpg" => "Service van conversion with orange racking, air compressor and hose reel",
    "2023/09/SVH-vans-5-1.jpg" => "MAN TGE service van conversion with racking and a red air compressor",
    "2023/09/TGE-Camper-2-1.jpg" => "Kitchen with sink and hob in a MAN TGE camper conversion",
    "2023/09/TGE-Camper-3-1.jpg" => "Bed and storage inside a MAN TGE camper conversion",
    "2023/09/TGE-Camper-5-1.jpg" => "Fold-out washbasin in a MAN TGE camper conversion",
    "2025/02/image001-7.png" => "Dunnybees logo, a Steadplan sponsor",
);
$uploads = wp_get_upload_dir();
$out['alt_set'] = 0; $out['alt_missing'] = array();
foreach ( $nbm_alts as $rel => $alt ) {
    $aid = attachment_url_to_postid( trailingslashit( $uploads['baseurl'] ) . $rel );
    if ( ! $aid ) { $out['alt_missing'][] = $rel; continue; }
    if ( '' === trim( (string) get_post_meta( $aid, '_wp_attachment_image_alt', true ) ) ) {
        update_post_meta( $aid, '_wp_attachment_image_alt', $alt );
        $out['alt_set']++;
    }
}

if ( function_exists( 'nbm_purge_page_cache' ) ) { nbm_purge_page_cache(); }
header( 'Content-Type: application/json' );
header( 'Cache-Control: no-store' );
header( 'X-LiteSpeed-Cache-Control: no-cache' );
echo wp_json_encode( $out, JSON_UNESCAPED_SLASHES );
@unlink( __FILE__ );
