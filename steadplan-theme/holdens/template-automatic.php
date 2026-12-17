<?php
/*
Template Name: Automatic vans for sale (NBM)
*/
// NBM 1.5.0: landing page for automatic vans (most of the stock), with the live list of every
// automatic van. Title and description are set in functions.php.
wp_enqueue_style('homeStyles');
get_header();
$nbm_a = nbm_auto_stock();
?>
<?php echo nbm_stock_css(); ?>
<style>
.nbm-auto{background:#2B2E34;color:#fff;padding:150px 0 90px}
@media(max-width:1099px){.nbm-auto{padding:125px 0 60px}}
.nbm-auto h1{font-family:"Sora",sans-serif;font-weight:500;font-size:clamp(36px,4.6vw,64px);line-height:1.05;margin:0 0 18px;color:#fff}
.nbm-auto .lead{font-size:clamp(17px,1.4vw,20px);line-height:1.6;color:#c9cacd;max-width:62ch;margin:0 0 36px}
.nbm-auto .nbm-auto-links{display:flex;flex-wrap:wrap;gap:12px;margin-top:40px}
.nbm-auto .nbm-auto-links .nbm-btn{margin-top:0}
</style>
<section class="nbm-auto">
    <div class="wrapper">
        <h1>Automatic vans for sale</h1>
        <p class="lead"><?php
            echo esc_html( $nbm_a['count'] && $nbm_a['all']
                ? $nbm_a['count'] . ' of the ' . $nbm_a['all'] . ' vans in our stock are automatics, and here they all are, straight from our live stock list.'
                : 'Every automatic van in our stock, straight from our live stock list.' );
            ?> Most are new MAN TGEs, for sale from Steadplan, the MAN TGE dealer with branches in Leeds, Burnley and Rochdale. Finance, leasing and servicing come from the same team.</p>
        <?php echo $nbm_a['count'] ? nbm_stock_cards( array( 'posts_per_page' => 100, 'post__in' => $nbm_a['ids'] ) ) : ''; ?>
        <div class="nbm-auto-links">
            <a class="nbm-btn" href="<?php echo esc_url( home_url( '/showroom/' ) ); ?>">See all vans for sale<?php echo nbm_arrow(); ?></a>
            <?php if ( get_page_by_path( 'man-tge-for-sale' ) ) : ?>
            <a class="nbm-btn nbm-btn-white" href="<?php echo esc_url( home_url( '/man-tge-for-sale/' ) ); ?>">MAN TGE vans for sale<?php echo nbm_arrow(); ?></a>
            <?php endif; ?>
        </div>
    </div>
</section>
<script>
// The theme hides the header until each template's intro animation brings it in (same as the MAN TGE page).
document.addEventListener('DOMContentLoaded', function () {
    var h = document.querySelector('header');
    if (!h) return;
    if (window.gsap) { gsap.to(h, { y: 0, duration: .3 }); } else { h.style.transform = 'none'; }
});
</script>
<?php get_footer(); ?>
