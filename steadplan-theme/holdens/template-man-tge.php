<?php
/*
Template Name: MAN TGE for sale (NBM)
*/
// NBM, Dec 2026: the page for "MAN TGE for sale" style searches. Live stock comes from
// the AutoTrader feed; everything else is written for buyers comparing TGEs.
wp_enqueue_style('homeStyles');
get_header();

$nbm_tge = new WP_Query( array(
    'post_type' => 'vehicle', 'post_status' => 'publish', 'posts_per_page' => 60, 'fields' => 'ids',
    'orderby' => 'date', 'order' => 'DESC', 'no_found_rows' => true,
    'meta_query' => array( array( 'key' => 'model', 'value' => 'TGE', 'compare' => 'LIKE' ) ),
) );
$nbm_count = count( $nbm_tge->posts );
$nbm_branches = function_exists( 'nbm_branch_pages' ) ? nbm_branch_pages() : array();
$nbm_faq = array(
    array( 'Is the MAN TGE the same as a Volkswagen Crafter?', 'The MAN TGE is built on the same platform as the Volkswagen Crafter, in the same factory in Poland, so it shares the Crafter\'s engines, gearboxes and cab. It comes with MAN\'s own warranty, servicing network and truck-dealer support, and it is badged and specified as a MAN.' ),
    array( 'What do 3.140, 3.160 and 3.180 mean?', 'The first number is the weight class (3 for the 3.5-tonne vans that most drivers can drive on a car licence, 4 and 5 for the heavier versions) and the last three digits are the engine output in PS. So a TGE 3.180 is a 3.5-tonne van with the 180 PS 2.0-litre diesel.' ),
    array( 'Which body types can I get?', 'Panel vans in standard, long and extra-long lengths with normal, high and super-high roofs, plus crew vans, chassis cabs for tippers, dropsides and Lutons, minibuses and camper bases. Front-wheel drive, rear-wheel drive and four-wheel drive (4x4) versions are all available.' ),
    array( 'Can you service and repair my TGE?', 'Yes. All three Steadplan branches service and repair MAN TGE vans and MAN trucks, so you can buy, service and fix your van in the same place.' ),
    array( 'Do you offer finance and leasing?', 'Yes. We offer finance on vans we sell and van leasing, including fleet deals. Ask any branch for a quote.' ),
    array( 'Can you convert a TGE for my trade?', 'Yes. We fit wheel and tyre upgrades, bull bars and light bars, roof racks and other everyday conversions, and arrange specialist bodies such as tippers, dropsides and Lutons.' ),
);
?>
<style>
.nbm-tge-hero{background:#2B2E34;color:#fff;padding:150px 0 70px}
.nbm-tge .wrapper{max-width:1240px;margin:0 auto;padding:0 20px}
.nbm-tge-hero h1{font-size:clamp(38px,5vw,72px);line-height:1.02;margin:0 0 18px;color:#fff}
.nbm-tge-hero .kicker{display:block;font-size:clamp(14px,1.5vw,18px);letter-spacing:.08em;text-transform:uppercase;color:#e3f74d;margin-bottom:14px;font-weight:600}
.nbm-tge-hero p{font-size:clamp(17px,1.6vw,21px);max-width:62ch;margin:0 0 26px;color:#e6e6ea}
.nbm-tge-hero .btns a{display:inline-block;margin:0 10px 10px 0;padding:13px 24px;border-radius:30px;font-weight:600;text-decoration:none}
.nbm-tge-hero .btn-main{background:#e3f74d;color:#101010}.nbm-tge-hero .btn-alt{border:1px solid #fff;color:#fff}
.nbm-tge-section{padding:60px 0}.nbm-tge-section:nth-of-type(even){background:#f4f4f6}
.nbm-tge-section h2{font-size:clamp(26px,3vw,40px);margin:0 0 14px;color:#101010}
.nbm-tge-section h3,.nbm-tge-section p,.nbm-tge-section li,.nbm-tge-faq summary{color:#2B2E34}
.nbm-tge-section a{color:#6F49F6}
.nbm-tge-section p,.nbm-tge-section li{font-size:17px;line-height:1.6;max-width:75ch}
.nbm-tge-cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:24px}
.nbm-tge-cols h3{margin:0 0 8px;font-size:20px}
.nbm-tge-faq details{border-bottom:1px solid #ddd;padding:16px 0;max-width:900px}
.nbm-tge-faq summary{font-weight:600;font-size:18px;cursor:pointer}
.nbm-tge-branch a{color:#6F49F6}
</style>

<div class="nbm-tge">
<section class="nbm-tge-hero">
    <div class="wrapper">
        <h1><span class="kicker">Steadplan Leeds &middot; Burnley &middot; Rochdale</span>MAN TGE for sale.</h1>
        <p>New and used MAN TGE vans from one of the UK's leading MAN TGE dealers. <?php echo $nbm_count ? esc_html( $nbm_count ) . ' TGEs in stock right now, ' : ''; ?>from panel vans and crew vans to tippers, Lutons and 4x4s, with finance, leasing and MAN-trained servicing at all three branches.</p>
        <div class="btns">
            <a class="btn-main" href="#stock">See TGEs in stock</a>
            <a class="btn-alt" href="#enquire">Make an enquiry</a>
        </div>
    </div>
</section>

<section class="nbm-tge-section" id="stock">
    <div class="wrapper">
        <h2>MAN TGE vans in stock now.</h2>
        <p>Live from our stock list and updated every day. Click any van for photos, full specification and price.</p>
        <?php
        if ( $nbm_count && function_exists( 'nbm_stock_cards' ) ) {
            echo nbm_stock_css();
            echo nbm_stock_cards( array( 'post__in' => $nbm_tge->posts, 'orderby' => 'post__in', 'posts_per_page' => 60 ) );
        } else {
            echo '<p>New TGE stock arrives every week. <a href="' . esc_url( home_url( '/showroom/' ) ) . '">See everything for sale</a> or call your nearest branch.</p>';
        }
        ?>
    </div>
</section>

<section class="nbm-tge-section">
    <div class="wrapper">
        <h2>Which MAN TGE is right for you?</h2>
        <div class="nbm-tge-cols">
            <div><h3>Panel vans</h3><p>The everyday TGE for trades, couriers and fleets. Standard, long and extra-long lengths with normal, high or super-high roofs, so you can match the load space to the job.</p></div>
            <div><h3>Crew vans</h3><p>A second row of seats for the team and a load bay behind. Popular with builders, groundworkers and utility crews.</p></div>
            <div><h3>Tippers, dropsides and Lutons</h3><p>Chassis-cab TGEs fitted with the body you need. Single or double cab, with heavier versions for bigger payloads.</p></div>
            <div><h3>4x4 TGEs</h3><p>Four-wheel drive for site work, farms and winter roads, including versions with the 180 PS biturbo diesel.</p></div>
        </div>
    </div>
</section>

<section class="nbm-tge-section">
    <div class="wrapper">
        <h2>Why buy your TGE from Steadplan?</h2>
        <ul>
            <li><strong>MAN specialists.</strong> We sell and service MAN vans and trucks every day, and our workshops know the TGE inside out.</li>
            <li><strong>Three branches.</strong> Leeds, Burnley and Rochdale, so sales, servicing and repairs are close to where you work.</li>
            <li><strong>Finance, leasing and fleets.</strong> Finance on the vans we sell, van leasing, and fleet deals for bigger orders.</li>
            <li><strong>Conversions done for you.</strong> Wheels and tyres, bull bars, light bars, roof racks and specialist bodies.</li>
        </ul>
        <p>See <a href="<?php echo esc_url( home_url( '/leasing/' ) ); ?>">van leasing</a>, <a href="<?php echo esc_url( home_url( '/conversions/' ) ); ?>">conversions</a> and <a href="<?php echo esc_url( home_url( '/maintenance/' ) ); ?>">servicing and maintenance</a>.</p>
    </div>
</section>

<section class="nbm-tge-section nbm-tge-branch">
    <div class="wrapper">
        <h2>Find your nearest Steadplan branch.</h2>
        <div class="nbm-tge-cols">
            <?php foreach ( $nbm_branches as $nbm_page_id => $b ) : ?>
                <div>
                    <h3><a href="<?php echo esc_url( get_permalink( $nbm_page_id ) ); ?>">MAN TGE dealer in <?php echo esc_html( $b['town'] ); ?></a></h3>
                    <p><?php echo esc_html( ucfirst( $b['place'] ) ); ?>.<br>Call <a href="tel:<?php echo esc_attr( $b['tel'] ); ?>"><?php echo esc_html( $b['phone'] ); ?></a></p>
                </div>
            <?php endforeach; ?>
        </div>
    </div>
</section>

<section class="nbm-tge-section nbm-tge-faq">
    <div class="wrapper">
        <h2>MAN TGE questions.</h2>
        <?php foreach ( $nbm_faq as $f ) : ?>
            <details><summary><?php echo esc_html( $f[0] ); ?></summary><p><?php echo esc_html( $f[1] ); ?></p></details>
        <?php endforeach; ?>
    </div>
</section>
</div>

<section class="contactForm" id="enquire">
    <div class="bg onScreen"></div>
    <div class="wrapper">
        <div class="textWrapper">
            <div class="titleWrapper"><h2>Ask about a MAN TGE</h2></div>
            <div class="formWrapper"><?php echo do_shortcode( '[contact-form-7 id="5" title="Contact form"]' ); ?></div>
            <div class="rightSide"></div>
        </div>
    </div>
</section>

<script type="application/ld+json"><?php
echo wp_json_encode( array(
    '@context' => 'https://schema.org',
    '@type' => 'FAQPage',
    'mainEntity' => array_map( function ( $f ) {
        return array( '@type' => 'Question', 'name' => $f[0], 'acceptedAnswer' => array( '@type' => 'Answer', 'text' => $f[1] ) );
    }, $nbm_faq ),
), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE );
?></script>

<script>
// The theme hides the header until each template's intro animation brings it in.
document.addEventListener('DOMContentLoaded', function () {
    var h = document.querySelector('header');
    if (!h) return;
    if (window.gsap) { gsap.to(h, { y: 0, duration: .3 }); } else { h.style.transform = 'none'; }
});
</script>

<?php get_footer(); ?>
