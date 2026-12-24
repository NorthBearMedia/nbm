<?php
/*
Template Name: MAN TGE for sale (NBM)
*/
// NBM, Dec 2026: the page for "MAN TGE for sale" style searches. Live stock comes from
// the AutoTrader feed; everything else is written for buyers comparing TGEs.
// 1.3.8: rebuilt in the site's own look (dark sections, #1F2125 panels with 22px
// corners, white Sora headings, lime and red accents), every section readable.
wp_enqueue_style('homeStyles');
get_header();

$nbm_tge_q = array(
    'post_type' => 'vehicle', 'post_status' => 'publish', 'posts_per_page' => 60, 'fields' => 'ids',
    'orderby' => 'date', 'order' => 'DESC', 'no_found_rows' => true,
    'meta_query' => array( array( 'key' => 'model', 'value' => 'TGE', 'compare' => 'LIKE' ) ),
);
$nbm_tge      = new WP_Query( $nbm_tge_q );
$nbm_ids      = $nbm_tge->posts;
$nbm_count    = count( $nbm_ids );
$nbm_branches = function_exists( 'nbm_branch_pages' ) ? nbm_branch_pages() : array();

// One card per body type, each with a live photo and count from current TGE stock.
$nbm_types = array(
    array( 'title' => 'Panel vans', 'tax' => 'panel-van', 'url' => home_url( '/body-type/panel-van/' ), 'cta' => 'See panel vans',
        'text' => 'The everyday TGE for trades, couriers and fleets. Standard, long and extra-long, with normal, high or super-high roofs.' ),
    array( 'title' => 'Crew vans', 'tax' => 'crew-van', 'url' => home_url( '/body-type/crew-van/' ), 'cta' => 'See crew vans',
        'text' => 'A second row of seats for the team and a load bay behind. Popular with builders, groundworkers and utility crews.' ),
    array( 'title' => 'Tippers, dropsides and Lutons', 'tax' => 'chassis-cab', 'url' => home_url( '/body-type/chassis-cab/' ), 'cta' => 'See chassis cabs',
        'text' => 'Chassis-cab TGEs fitted with the body you need, single or double cab, with heavier versions for bigger payloads.' ),
    array( 'title' => '4x4 TGEs', 'search' => '4WD', 'url' => '#enquire', 'cta' => 'Ask about a 4x4',
        'text' => 'Four-wheel drive for site work, farms and winter roads, including versions with the 180 PS biturbo diesel.' ),
);
foreach ( $nbm_types as $i => $t ) {
    $args = array( 'post_type' => 'vehicle', 'post_status' => 'publish', 'posts_per_page' => 1, 'fields' => 'ids',
        'orderby' => 'date', 'order' => 'DESC',
        'meta_query' => array( array( 'key' => 'model', 'value' => 'TGE', 'compare' => 'LIKE' ) ) );
    if ( ! empty( $t['tax'] ) ) { $args['tax_query'] = array( array( 'taxonomy' => 'body_type', 'field' => 'slug', 'terms' => $t['tax'] ) ); }
    if ( ! empty( $t['search'] ) ) { $args['s'] = $t['search']; }
    $q      = new WP_Query( $args );
    $photos = $q->posts ? nbm_vehicle_photos( $q->posts[0] ) : array();
    $nbm_types[ $i ]['count'] = (int) $q->found_posts;
    $nbm_types[ $i ]['img']   = $photos ? nbm_at_img( $photos[0], 'w600' ) : '';
    $nbm_types[ $i ]['alt']   = $q->posts ? nbm_vehicle_alt( $q->posts[0] ) : '';
}

$nbm_why = array(
    array( 'MAN specialists', 'We sell and service MAN vans and trucks every day, and our MAN-trained technicians know the TGE inside out.' ),
    array( 'Three branches', 'Leeds, Burnley and Rochdale, covering the north west and Yorkshire, so sales, servicing and repairs are close to where you work.' ),
    array( 'Finance, leasing and fleets', 'Finance on the vans we sell, van leasing, and fleet deals when you need more than one.' ),
    array( 'Conversions done for you', 'Wheels and tyres, bull bars, light bars, roof racks and specialist bodies, fitted before you collect.' ),
);
$nbm_faq = array(
    array( 'Is the MAN TGE the same as a Volkswagen Crafter?', 'The MAN TGE is built on the same platform as the Volkswagen Crafter, in the same factory in Poland, so it shares the Crafter\'s engines, gearboxes and cab. It comes with MAN\'s own warranty, servicing network and truck-dealer support, and it is badged and specified as a MAN.' ),
    array( 'What do 3.140, 3.160 and 3.180 mean?', 'The first number is the weight class (3 for the 3.5-tonne vans that most drivers can drive on a car licence, 4 and 5 for the heavier versions) and the last three digits are the engine output in PS. So a TGE 3.180 is a 3.5-tonne van with the 180 PS 2.0-litre diesel.' ),
    array( 'Which body types can I get?', 'Panel vans in standard, long and extra-long lengths with normal, high and super-high roofs, plus crew vans, chassis cabs for tippers, dropsides and Lutons, minibuses and camper bases. Front-wheel drive, rear-wheel drive and four-wheel drive (4x4) versions are all available.' ),
    array( 'Can you service and repair my TGE?', 'Yes. All three Steadplan branches service and repair MAN TGE vans and MAN trucks, so you can buy, service and fix your van in the same place.' ),
    array( 'Do you offer finance and leasing?', 'Yes. We offer finance on vans we sell and van leasing, including fleet deals. Ask any branch for a quote.' ),
    array( 'Can you convert a TGE for my trade?', 'Yes. We fit wheel and tyre upgrades, bull bars and light bars, roof racks and other everyday conversions, and arrange specialist bodies such as tippers, dropsides and Lutons.' ),
);
$nbm_show_first = 8;

// 1.5.4: UK prices by engine, read from live stock (new panel vans only, so like for like).
$nbm_engines = array(
    '3.140' => array( 'text' => 'The everyday engine, for trades, local rounds and lighter loads.', 'count' => 0, 'from' => 0, 'drive' => array(), 'box' => array() ),
    '3.160' => array( 'text' => 'The step up in power, for heavier loads and regular motorway miles.', 'count' => 0, 'from' => 0, 'drive' => array(), 'box' => array() ),
    '3.180' => array( 'text' => 'The most powerful of the three, a biturbo diesel for towing, full loads and 4x4 work.', 'count' => 0, 'from' => 0, 'drive' => array(), 'box' => array() ),
);
foreach ( $nbm_ids as $id ) {
    $name = get_the_title( $id );
    if ( 'New' !== get_post_meta( $id, 'condition', true ) || 'Panel Van' !== get_post_meta( $id, 'body_type', true ) ) { continue; }
    if ( ! preg_match( '/\b3\.?(140|160|180)/', $name, $m ) ) { continue; }
    $e = '3.' . $m[1];
    $nbm_engines[ $e ]['count']++;
    $price = (int) preg_replace( '/[^0-9.]/', '', get_post_meta( $id, 'supplied_price', true ) );
    if ( $price > 0 && ( ! $nbm_engines[ $e ]['from'] || $price < $nbm_engines[ $e ]['from'] ) ) { $nbm_engines[ $e ]['from'] = $price; }
    if ( preg_match( '/\b(FWD|RWD|4WD)\b/', $name, $d ) ) { $nbm_engines[ $e ]['drive'][ $d[1] ] = str_replace( array( 'FWD', 'RWD', '4WD' ), array( 'front-wheel drive', 'rear-wheel drive', '4x4' ), $d[1] ); }
    $g = strtolower( get_post_meta( $id, 'transmission', true ) );
    if ( $g ) { $nbm_engines[ $e ]['box'][ $g ] = $g; }
}
$nbm_uk = array(
    array( 'See the van online', 'Every TGE we have for sale is on this site with its photos, full specification and price, so you can narrow it down from home.' ),
    array( 'Ask before you travel', 'Send us a message with the van you like and what you need it to do. We will answer your questions before you make the trip.' ),
    array( 'Get a finance quote', 'We offer finance on the vans we sell, plus van leasing and fleet deals. Ask for a quote with your enquiry.' ),
);
?>
<?php echo function_exists( 'nbm_stock_css' ) ? nbm_stock_css() : ''; ?>
<style>
.nbm-tge{background:#2B2E34;color:#fff}
.nbm-tge .nbm-wrap{max-width:1320px;margin:0 auto;padding:0 40px}
@media(max-width:767px){.nbm-tge .nbm-wrap{padding:0 20px}}
.nbm-tge h1,.nbm-tge h2,.nbm-tge h3{font-family:"Sora",sans-serif;font-weight:500;color:#fff}
.nbm-kicker{display:block;font-family:"Sora",sans-serif;font-size:clamp(13px,1.1vw,15px);font-weight:600;letter-spacing:.1em;text-transform:uppercase;color:#E3F74D;margin:0 0 16px}

.nbm-tge-hero{padding:150px 0 90px}
@media(max-width:1099px){.nbm-tge-hero{padding:125px 0 60px}}
.nbm-tge-hero-grid{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,.95fr);gap:60px;align-items:center}
@media(max-width:899px){.nbm-tge-hero-grid{grid-template-columns:minmax(0,1fr);gap:36px}}
.nbm-tge-hero h1{font-size:clamp(42px,5.4vw,78px);line-height:1;margin:0 0 24px;text-wrap:balance}
.nbm-tge-hero .lead{font-size:clamp(18px,1.45vw,21px);line-height:1.55;color:#d6d7da;max-width:54ch;margin:0 0 32px}
.nbm-btns{display:flex;flex-wrap:wrap;gap:12px}
.nbm-tge-hero figure{margin:0;border-radius:22px;overflow:hidden;aspect-ratio:4/3;background:#1F2125}
.nbm-tge-hero figure img{width:100%;height:100%;object-fit:cover;display:block}
.nbm-facts{display:flex;flex-wrap:wrap;gap:16px 40px;margin:40px 0 0;padding:0;list-style:none}
.nbm-facts li{font-size:15px;line-height:1.4;color:#adadad}
.nbm-facts strong{display:block;font-family:"Sora",sans-serif;font-size:30px;font-weight:600;color:#fff;line-height:1.15}

.nbm-sec{padding:90px 0}
@media(max-width:767px){.nbm-sec{padding:60px 0}}
.nbm-sec-alt{background:#1F2125}
.nbm-sec h2{font-size:clamp(30px,3.4vw,48px);line-height:1.1;margin:0 0 14px}
.nbm-sec .intro{font-size:18px;line-height:1.6;color:#c9cacd;max-width:62ch;margin:0 0 40px}
.nbm-grid{display:grid;gap:20px;grid-template-columns:repeat(4,minmax(0,1fr))}
@media(max-width:1099px){.nbm-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:599px){.nbm-grid{grid-template-columns:minmax(0,1fr)}}
.nbm-card{background:#2B2E34;border-radius:22px;padding:28px 26px;display:flex;flex-direction:column}
.nbm-sec:not(.nbm-sec-alt) .nbm-card{background:#1F2125}
.nbm-card .num{font-family:"Sora",sans-serif;font-size:15px;font-weight:600;letter-spacing:.08em;color:#ED4233;margin:0 0 20px}
.nbm-card h3{font-size:22px;line-height:1.2;margin:0 0 12px}
.nbm-card p{font-size:16.5px;line-height:1.6;color:#c9cacd;margin:0}
.nbm-type{padding:12px 12px 24px}
.nbm-type img{width:100%;height:auto;aspect-ratio:4/3;object-fit:cover;border-radius:16px;display:block;margin:0 0 20px;background:#2B2E34}
.nbm-type h3,.nbm-type p,.nbm-type .stock,.nbm-type .nbm-more{margin-left:10px;margin-right:10px}
.nbm-type .stock{font-family:"Sora",sans-serif;font-size:13px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:#E3F74D;margin-bottom:8px}
.nbm-type p{flex:1;margin-bottom:22px}
.nbm-more{display:inline-flex;align-items:center;gap:8px;font-family:"Sora",sans-serif;font-size:14px;font-weight:500;letter-spacing:.05em;text-transform:uppercase;color:#E3F74D;text-decoration:none;transition:gap .2s}
.nbm-more:hover{gap:12px}.nbm-more svg{width:18px;height:18px;flex:none}
.nbm-links{display:flex;flex-wrap:wrap;gap:12px;margin-top:36px}

.nbm-grid-3{grid-template-columns:repeat(3,minmax(0,1fr))}
@media(max-width:899px){.nbm-grid-3{grid-template-columns:minmax(0,1fr)}}
.nbm-price .from{font-family:"Sora",sans-serif;font-size:clamp(20px,1.7vw,24px);font-weight:600;line-height:1.3;color:#E3F74D;margin:0 0 14px}
.nbm-price .spec{font-size:15px;color:#adadad;margin-top:14px}

.nbm-stock-all{margin-top:20px}
.nbm-stock-all>summary{list-style:none;display:inline-flex;margin-top:14px}
.nbm-stock-all>summary::-webkit-details-marker{display:none}
.nbm-stock-all[open]>summary{display:none}

.nbm-branch h3{font-size:26px;margin:0 0 14px}
.nbm-branch address{font-style:normal;font-size:16.5px;line-height:1.6;color:#c9cacd;margin:0 0 24px;flex:1}
.nbm-branch .nbm-btns{flex-direction:column;align-items:flex-start;gap:16px}

.nbm-faq-grid{display:grid;grid-template-columns:minmax(0,.8fr) minmax(0,1.2fr);gap:60px;align-items:start}
@media(max-width:899px){.nbm-faq-grid{grid-template-columns:minmax(0,1fr);gap:24px}}
.nbm-faq details{background:#1F2125;border-radius:16px;margin:0 0 12px;padding:0 24px}
.nbm-faq summary{list-style:none;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:20px;padding:20px 0;font-family:"Sora",sans-serif;font-size:18px;font-weight:500;color:#fff}
.nbm-faq summary::-webkit-details-marker{display:none}
.nbm-faq summary:after{content:"+";flex:none;font-size:28px;font-weight:300;line-height:1;color:#E3F74D;transition:transform .25s}
.nbm-faq details[open] summary:after{transform:rotate(45deg)}
.nbm-faq details p{font-size:16.5px;line-height:1.65;color:#c9cacd;margin:0;padding:0 0 22px}
</style>

<div class="nbm-tge">
<section class="nbm-tge-hero">
    <div class="nbm-wrap nbm-tge-hero-grid">
        <div>
            <h1><span class="nbm-kicker">Steadplan Leeds &middot; Burnley &middot; Rochdale</span>MAN TGE for sale.</h1>
            <p class="lead">New and used MAN TGE vans from one of the UK's leading MAN TGE dealers, with finance, leasing and MAN-trained servicing at all three branches.</p>
            <div class="nbm-btns">
                <a class="nbm-btn nbm-btn-solid" href="#stock">See TGEs in stock<?php echo nbm_arrow(); ?></a>
                <a class="nbm-btn nbm-btn-white" href="#enquire">Make an enquiry</a>
            </div>
            <ul class="nbm-facts">
                <?php if ( $nbm_count ) : ?><li><strong><?php echo esc_html( $nbm_count ); ?></strong>TGEs in stock now</li><?php endif; ?>
                <li><strong>3</strong>branches with MAN workshops</li>
                <li><strong>New &amp; used</strong>panel, crew, chassis cab, 4x4</li>
            </ul>
        </div>
        <figure>
            <?php echo wp_get_attachment_image( 1718, 'large', false, array(
                'loading' => 'eager', 'fetchpriority' => 'high', 'decoding' => 'async',
                'sizes' => '(min-width: 900px) 45vw, 100vw',
            ) ); ?>
        </figure>
    </div>
</section>

<section class="nbm-stock" id="stock">
    <div class="wrapper">
        <span class="nbm-kicker">Live stock</span>
        <h2>MAN TGE vans in stock now.</h2>
        <p class="lead">Straight from our stock list and updated every day. Click any van for photos, the full specification and price.</p>
        <?php
        if ( $nbm_count ) {
            echo '<div class="nbm-stock-grid">';
            foreach ( array_slice( $nbm_ids, 0, $nbm_show_first ) as $id ) { echo nbm_stock_card( $id ); }
            echo '</div>';
            if ( $nbm_count > $nbm_show_first ) {
                echo '<details class="nbm-stock-all"><summary class="nbm-btn">Show all ' . esc_html( $nbm_count ) . ' TGEs in stock' . nbm_arrow() . '</summary><div class="nbm-stock-grid">';
                foreach ( array_slice( $nbm_ids, $nbm_show_first ) as $id ) { echo nbm_stock_card( $id ); }
                echo '</div></details>';
            }
        } else {
            echo '<p class="lead">New TGE stock arrives every week. <a href="' . esc_url( home_url( '/showroom/' ) ) . '">See everything for sale</a> or call your nearest branch.</p>';
        }
        ?>
    </div>
</section>

<section class="nbm-sec nbm-sec-alt">
    <div class="nbm-wrap">
        <span class="nbm-kicker">Choosing a TGE</span>
        <h2>Which MAN TGE is right for you?</h2>
        <p class="intro">Every TGE shares the same cab and engines, so the choice comes down to the body, the length and the drive.</p>
        <div class="nbm-grid">
            <?php foreach ( $nbm_types as $t ) : ?>
                <div class="nbm-card nbm-type">
                    <?php if ( $t['img'] ) : ?><img src="<?php echo esc_url( $t['img'] ); ?>" alt="<?php echo esc_attr( $t['alt'] ); ?>" width="480" height="360" loading="lazy" decoding="async"><?php endif; ?>
                    <span class="stock"><?php echo $t['count'] ? esc_html( $t['count'] ) . ' in stock' : 'Ask about availability'; ?></span>
                    <h3><?php echo esc_html( $t['title'] ); ?></h3>
                    <p><?php echo esc_html( $t['text'] ); ?></p>
                    <a class="nbm-more" href="<?php echo esc_url( $t['url'] ); ?>"><?php echo esc_html( $t['cta'] ); ?><?php echo nbm_arrow(); ?></a>
                </div>
            <?php endforeach; ?>
        </div>
    </div>
</section>

<section class="nbm-sec" id="uk-prices">
    <div class="nbm-wrap">
        <span class="nbm-kicker">UK prices</span>
        <h2>MAN TGE UK prices.</h2>
        <p class="intro">What a new MAN TGE panel van costs at Steadplan today, by engine. These prices come straight from our live stock and are before VAT.</p>
        <div class="nbm-grid nbm-grid-3">
            <?php foreach ( $nbm_engines as $name => $e ) : ?>
                <div class="nbm-card nbm-price">
                    <h3>MAN TGE <?php echo esc_html( $name ); ?></h3>
                    <span class="from"><?php echo $e['from'] ? 'From &pound;' . esc_html( number_format( $e['from'] ) ) . ' + VAT' : 'Ask for a price'; ?></span>
                    <p><?php echo esc_html( $e['text'] ); ?></p>
                    <?php if ( $e['count'] ) : ?><p class="spec"><?php
                        echo esc_html( $e['count'] . ' new panel van' . ( 1 === $e['count'] ? '' : 's' ) . ' in stock: ' . implode( ' or ', $e['drive'] ) . ( $e['box'] ? ', ' . implode( ' or ', $e['box'] ) : '' ) . '.' );
                    ?></p><?php endif; ?>
                </div>
            <?php endforeach; ?>
        </div>
        <div class="nbm-links"><a class="nbm-btn" href="#stock">See TGEs in stock<?php echo nbm_arrow(); ?></a></div>
    </div>
</section>

<section class="nbm-sec nbm-sec-alt">
    <div class="nbm-wrap">
        <span class="nbm-kicker">Across the UK</span>
        <h2>Buying a MAN TGE from anywhere in the UK.</h2>
        <p class="intro">You don't have to live near Leeds, Burnley or Rochdale to buy your next van from us.</p>
        <div class="nbm-grid nbm-grid-3">
            <?php foreach ( $nbm_uk as $n => $w ) : ?>
                <div class="nbm-card">
                    <span class="num"><?php echo esc_html( sprintf( '%02d', $n + 1 ) ); ?></span>
                    <h3><?php echo esc_html( $w[0] ); ?></h3>
                    <p><?php echo esc_html( $w[1] ); ?></p>
                </div>
            <?php endforeach; ?>
        </div>
        <div class="nbm-links"><a class="nbm-btn" href="#enquire">Make an enquiry<?php echo nbm_arrow(); ?></a></div>
    </div>
</section>

<section class="nbm-sec">
    <div class="nbm-wrap">
        <span class="nbm-kicker">Why Steadplan</span>
        <h2>Why buy your TGE from Steadplan?</h2>
        <div class="nbm-grid" style="margin-top:40px">
            <?php foreach ( $nbm_why as $n => $w ) : ?>
                <div class="nbm-card">
                    <span class="num"><?php echo esc_html( sprintf( '%02d', $n + 1 ) ); ?></span>
                    <h3><?php echo esc_html( $w[0] ); ?></h3>
                    <p><?php echo esc_html( $w[1] ); ?></p>
                </div>
            <?php endforeach; ?>
        </div>
        <div class="nbm-links">
            <a class="nbm-btn" href="<?php echo esc_url( home_url( '/leasing/' ) ); ?>">Van leasing<?php echo nbm_arrow(); ?></a>
            <a class="nbm-btn" href="<?php echo esc_url( home_url( '/conversions/' ) ); ?>">Conversions<?php echo nbm_arrow(); ?></a>
            <a class="nbm-btn" href="<?php echo esc_url( home_url( '/maintenance/' ) ); ?>">Servicing and maintenance<?php echo nbm_arrow(); ?></a>
        </div>
    </div>
</section>

<section class="nbm-sec nbm-sec-alt">
    <div class="nbm-wrap">
        <span class="nbm-kicker">Branches</span>
        <h2>Find your nearest Steadplan branch.</h2>
        <p class="intro">Buy, service and repair your TGE at any of our three branches.</p>
        <div class="nbm-grid" style="grid-template-columns:repeat(auto-fit,minmax(260px,1fr))">
            <?php foreach ( $nbm_branches as $nbm_page_id => $b ) : ?>
                <div class="nbm-card nbm-branch">
                    <h3>Steadplan <?php echo esc_html( $b['town'] ); ?></h3>
                    <address><?php echo implode( '<br>', array_map( 'esc_html', isset( $b['address'] ) ? $b['address'] : array( $b['place'] ) ) ); ?></address>
                    <div class="nbm-btns">
                        <a class="nbm-btn nbm-btn-solid" href="tel:<?php echo esc_attr( $b['tel'] ); ?>">Call <?php echo esc_html( $b['phone'] ); ?></a>
                        <a class="nbm-more" href="<?php echo esc_url( get_permalink( $nbm_page_id ) ); ?>">MAN TGE dealer in <?php echo esc_html( $b['town'] ); ?><?php echo nbm_arrow(); ?></a>
                    </div>
                </div>
            <?php endforeach; ?>
        </div>
    </div>
</section>

<section class="nbm-sec nbm-faq">
    <div class="nbm-wrap nbm-faq-grid">
        <div>
            <span class="nbm-kicker">Questions</span>
            <h2>MAN TGE questions.</h2>
            <p class="intro">Anything else, ask any branch or send us a message below.</p>
        </div>
        <div>
            <?php foreach ( $nbm_faq as $f ) : ?>
                <details><summary><?php echo esc_html( $f[0] ); ?></summary><p><?php echo esc_html( $f[1] ); ?></p></details>
            <?php endforeach; ?>
        </div>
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
