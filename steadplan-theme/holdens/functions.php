<?php
/**
 * Tom theme functions and definitions
 * */

// NBM 1.3.6: stylesheet URLs carry the theme version from style.css (bumped on every
// deploy), so browsers fetch changed CSS at once. It was fixed at "2.8.4", and CSS is
// cached for 7 days, so returning visitors could keep old styles after an update.
$themeVersion = wp_get_theme( get_template() )->get( 'Version' );
if ( ! $themeVersion ) { $themeVersion = '2.8.4'; }

// NBM: wheelbase_type archives are empty and 404, yet Yoast was listing them in the
// sitemap (source of the Search Console 404 alerts). Keep the taxonomy out of the sitemap.
add_filter('wpseo_sitemap_exclude_taxonomy', function ($exclude, $taxonomy) {
    return $taxonomy === 'wheelbase_type' ? true : $exclude;
}, 10, 2);

// NBM: /showroom/ and /careers/ are served by the vehicle and careers post-type archives,
// not by the pages of the same slug, so page-level Yoast titles/descriptions never apply.
add_filter('wpseo_title', function ($title) {
    if (is_post_type_archive('vehicle')) {
        return 'Vans for Sale | New and Used MAN TGE Stock | Steadplan';
    }
    if (is_post_type_archive('careers')) {
        return 'Careers at Steadplan | Commercial Vehicle Jobs in Leeds, Rochdale and Burnley';
    }
    return $title;
}, 25);
add_filter('wpseo_metadesc', function ($desc) {
    if (is_post_type_archive('vehicle')) {
        return 'Browse new and used MAN TGE vans and commercial vehicles in stock at Steadplan Leeds, Rochdale and Burnley. Filter by body type, wheelbase and fuel, or call to enquire.';
    }
    if (is_post_type_archive('careers')) {
        return 'Careers at Steadplan. Join a growing MAN commercial vehicle dealer group with sites in Leeds, Rochdale and Burnley. See our current vacancies in sales, workshop and admin.';
    }
    return $desc;
}, 25);

function theme_setup() {

	add_theme_support( 'post-thumbnails' );

	// Add custom image size used in Cover Template.
	add_image_size( 'twentytwenty-fullscreen', 1980, 9999 );
	add_theme_support( 'align-wide' );
	add_theme_support( 'responsive-embeds' );
}

add_action( 'after_setup_theme', 'theme_setup' );

/**
 * Register and Enqueue Styles.
 */
function register_styles() {

	global $themeVersion;

    // Theme
	wp_enqueue_style( 'headerStyles', get_template_directory_uri() . '/css/header.css', array(), $themeVersion );
    wp_enqueue_style( 'footerStyles', get_template_directory_uri() . '/css/footer.css', array(), $themeVersion );

	wp_register_style( 'homeStyles', get_template_directory_uri() . '/css/home.css', array(), $themeVersion );
	wp_register_style( 'vehicleStyles', get_template_directory_uri() . '/css/vehicle.css', array(), $themeVersion );
	wp_register_style( 'aboutStyles', get_template_directory_uri() . '/css/about.css', array(), $themeVersion );
	wp_register_style( 'whatWeDoStyles', get_template_directory_uri() . '/css/whatwedo.css', array(), $themeVersion );
	wp_register_style( 'workStyles', get_template_directory_uri() . '/css/work.css', array(), $themeVersion );
	wp_register_style( 'blogStyles', get_template_directory_uri() . '/css/blog.css', array(), $themeVersion );
	wp_register_style( 'contactStyles', get_template_directory_uri() . '/css/contact.css', array(), $themeVersion );
    wp_register_style( 'showroomPPCStyles', get_template_directory_uri() . '/css/ppc-showroom.css', array(), $themeVersion );
	
}
add_action( 'wp_enqueue_scripts', 'register_styles' );

/**
 * Register and Enqueue Scripts.
 */
function register_scripts() {

	global $themeVersion;
	wp_enqueue_script( 'scripts', get_template_directory_uri() . '/js/script.js', array(), $themeVersion, false );
	// wp_enqueue_script( 'barba', get_template_directory_uri() . '/js/lib/barba.min.js', array(), $themeVersion, false );
	wp_enqueue_script( 'gsap', get_template_directory_uri() . '/js/lib/gsap.min.js', array(), $themeVersion, false );
	wp_enqueue_script( 'scrolltrigger', get_template_directory_uri() . '/js/lib/ScrollTrigger.min.js', array(), $themeVersion, false );
	// wp_enqueue_script( 'locomotive', get_template_directory_uri() . '/js/lib/locomotive.min.js', array(), $themeVersion, false );
}
add_action( 'wp_enqueue_scripts', 'register_scripts' );


// Hide the admin bar
add_filter('show_admin_bar', '__return_false');


/**
 * Register navigation menus
 */
function register_my_menus() {
    register_nav_menus(
      array(
        'header'  => 'Header Menu',
        'home'  => 'Home Menu',
        'useful'  => 'Useful Menu',
		'mobile'  => 'Mobile Menu',
        'footer'   => 'Footer Menu'
      )
    );
}
add_action( 'init', 'register_my_menus' );



// Remove unnecessary header information
function remove_header_info() {
    remove_action('wp_head', 'feed_links_extra', 3);
    remove_action('wp_head', 'rsd_link');
    remove_action('wp_head', 'wlwmanifest_link');
    remove_action('wp_head', 'wp_generator');
    remove_action('wp_head', 'start_post_rel_link');
    remove_action('wp_head', 'index_rel_link');
    remove_action('wp_head', 'parent_post_rel_link', 10, 0);
    remove_action('wp_head', 'adjacent_posts_rel_link_wp_head',10,0); // for WordPress >= 3.0
}
add_action('init', 'remove_header_info');

// Remove wp version meta tag and from rss feed
add_filter('the_generator', '__return_false');

// Disable ping back scanner
// NBM 1.5.0: the 'wp_xmlrpc_server_class' => false filter made xmlrpc.php crash with a 500.
// XML-RPC stays switched off here, and .htaccess now blocks xmlrpc.php outright (403).
add_filter('xmlrpc_enabled', '__return_false');


// NBM 1.5.0: the feeds were switched off with wp_die(), which answered /feed/ with a 500 error
// page. The normal WordPress feeds (news posts) are back.

// Remove xpingback header
function remove_x_pingback($headers) {
    unset($headers['X-Pingback']);
    return $headers;
}
add_filter('wp_headers', 'remove_x_pingback');




add_action('admin_init', function () {
    // Redirect any user trying to access comments page
    global $pagenow;
    
    if ($pagenow === 'edit-comments.php') {
        wp_redirect(admin_url());
        exit;
    }

    // Remove comments metabox from dashboard
    remove_meta_box('dashboard_recent_comments', 'dashboard', 'normal');

    // Disable support for comments and trackbacks in post types
    foreach (get_post_types() as $post_type) {
        if (post_type_supports($post_type, 'comments')) {
            remove_post_type_support($post_type, 'comments');
            remove_post_type_support($post_type, 'trackbacks');
        }
    }
});

// Close comments on the front-end
add_filter('comments_open', '__return_false', 20, 2);
add_filter('pings_open', '__return_false', 20, 2);

// Hide existing comments
add_filter('comments_array', '__return_empty_array', 10, 2);

// Remove comments page in menu
add_action('admin_menu', function () {
    remove_menu_page('edit-comments.php');
});

// Remove comments links from admin bar
add_action('init', function () {
    if (is_admin_bar_showing()) {
        remove_action('admin_bar_menu', 'wp_admin_bar_comments_menu', 60);
    }
});


function remove_comments(){
        global $wp_admin_bar;
        $wp_admin_bar->remove_menu('comments');
}
add_action( 'wp_before_admin_bar_render', 'remove_comments' );

// custom thumbnail sizes

add_image_size( 'caseStudyImage', 1700, 1000, true );
add_image_size( 'featuredCaseStudy', 950, 680, true );
//add_image_size( 'clientLogos', 950, 300, true );

// single.php
add_image_size( 'blogFeatured', 800, 620, true );
add_image_size( 'blogThumb', 510, 306, true );
add_image_size( 'galleryThumb', 482, 374, true );
add_image_size( 'full', '', 1000, false );

// work archive
add_image_size( 'workThumb', 770, 600, true );

// work single
add_image_size( 'workFeatured', 1600, 590, true );

// excerpt length
add_filter( 'excerpt_length', function($length) {
    return 46;
} );

function new_excerpt_more( $more ) {
	return '...';
}
add_filter('excerpt_more', 'new_excerpt_more');

// select dropdown on form


function my_wpcf7_dropdown_form($html) {
	$text = 'Please select...';
	$html = str_replace('---', '' . $text . '', $html);
	return $html;
}
add_filter('wpcf7_form_elements', 'my_wpcf7_dropdown_form');


add_filter('wpcf7_form_elements', function($content) {
    $content = preg_replace('/<(span).*?class="\s*(?:.*\s)?wpcf7-form-control-wrap(?:\s[^"]+)?\s*"[^\>]*>(.*)<\/\1>/i', '\2', $content);

    return $content;
});



// remove p tag wrapper from around img tags in content of posts

// Remove P Tags Around Images 
// From: http://justlearnwp.com/remove-p-tag-around-wordpress-images/
function filter_ptags_on_images($content){
    return preg_replace('/<p>\s*(<a .*>)?\s*(<img .* \/>)\s*(<\/a>)?\s*<\/p>/iU', '\1\2\3', $content);
}
add_filter('the_content', 'filter_ptags_on_images');

// Custom Admin menu settings
function change_posts_menu_label() {
    global $menu;
    $menu[5][0] = 'News'; // Change the label to "Blog"
}
add_action( 'admin_menu', 'change_posts_menu_label' );

// Register Custom Post Type
function testimonials() {

	$labels = array(
		'name'                  => _x( 'Testimonials', 'Post Type General Name', 'text_domain' ),
		'singular_name'         => _x( 'Testimonial', 'Post Type Singular Name', 'text_domain' ),
		'menu_name'             => __( 'Testimonials', 'text_domain' ),
		'name_admin_bar'        => __( 'Testimonial', 'text_domain' ),
		'archives'              => __( 'Testimonials Archives', 'text_domain' ),
		'attributes'            => __( 'Testimonial Attributes', 'text_domain' ),
		'parent_item_colon'     => __( 'Parent Testimonial:', 'text_domain' ),
		'all_items'             => __( 'All Testimonial', 'text_domain' ),
		'add_new_item'          => __( 'Add New Testimonial', 'text_domain' ),
		'add_new'               => __( 'Add New', 'text_domain' ),
		'new_item'              => __( 'New Testimonial', 'text_domain' ),
		'edit_item'             => __( 'Edit Testimonial', 'text_domain' ),
		'update_item'           => __( 'Update Testimonial', 'text_domain' ),
		'view_item'             => __( 'View Testimonial', 'text_domain' ),
		'view_items'            => __( 'View Testimonial', 'text_domain' ),
		'search_items'          => __( 'Search Testimonial', 'text_domain' ),
		'not_found'             => __( 'Not found', 'text_domain' ),
		'not_found_in_trash'    => __( 'Not found in Trash', 'text_domain' ),
		'featured_image'        => __( 'Featured Image', 'text_domain' ),
		'set_featured_image'    => __( 'Set featured image', 'text_domain' ),
		'remove_featured_image' => __( 'Remove featured image', 'text_domain' ),
		'use_featured_image'    => __( 'Use as featured image', 'text_domain' ),
		'insert_into_item'      => __( 'Insert into Testimonial', 'text_domain' ),
		'uploaded_to_this_item' => __( 'Uploaded to this Testimonial', 'text_domain' ),
		'items_list'            => __( 'Testimonial list', 'text_domain' ),
		'items_list_navigation' => __( 'Testimonial list navigation', 'text_domain' ),
		'filter_items_list'     => __( 'Filter Testimonial list', 'text_domain' ),
	);
	$args = array(
		'label'                 => __( 'Testimonial', 'text_domain' ),
		'description'           => __( 'Testimonial Description', 'text_domain' ),
		'labels'                => $labels,
		'supports'              => array( 'title', 'editor' ),
		'hierarchical'          => false,
		'public'                => true,
		'show_ui'               => true,
		'show_in_menu'          => true,
		'menu_position'         => 6,
        'show_in_admin_bar'     => true,
        'menu_icon'             => 'dashicons-admin-comments',
		'show_in_nav_menus'     => true,
		'can_export'            => true,
		'has_archive'           => true,
		'exclude_from_search'   => true,
		'publicly_queryable'    => true,
		'capability_type'       => 'post',
	);
	register_post_type( 'testimonials', $args );

}
add_action( 'init', 'testimonials', 0 );

// Register Custom Post Type
function custom_careers_post_type() {

	$labels = array(
		'name'                  => _x( 'Careers', 'Post Type General Name', 'text_domain' ),
		'singular_name'         => _x( 'Career', 'Post Type Singular Name', 'text_domain' ),
		'menu_name'             => __( 'Careers', 'text_domain' ),
		'name_admin_bar'        => __( 'Career', 'text_domain' ),
		'archives'              => __( 'Careers Archives', 'text_domain' ),
		'attributes'            => __( 'Career Attributes', 'text_domain' ),
		'parent_item_colon'     => __( 'Parent Career:', 'text_domain' ),
		'all_items'             => __( 'All Careers', 'text_domain' ),
		'add_new_item'          => __( 'Add New Career', 'text_domain' ),
		'add_new'               => __( 'Add New', 'text_domain' ),
		'new_item'              => __( 'New Career', 'text_domain' ),
		'edit_item'             => __( 'Edit Career', 'text_domain' ),
		'update_item'           => __( 'Update Career', 'text_domain' ),
		'view_item'             => __( 'View Career', 'text_domain' ),
		'view_items'            => __( 'View Careers', 'text_domain' ),
		'search_items'          => __( 'Search Careers', 'text_domain' ),
		'not_found'             => __( 'Not found', 'text_domain' ),
		'not_found_in_trash'    => __( 'Not found in Trash', 'text_domain' ),
		'featured_image'        => __( 'Featured Image', 'text_domain' ),
		'set_featured_image'    => __( 'Set featured image', 'text_domain' ),
		'remove_featured_image' => __( 'Remove featured image', 'text_domain' ),
		'use_featured_image'    => __( 'Use as featured image', 'text_domain' ),
		'insert_into_item'      => __( 'Insert into Career', 'text_domain' ),
		'uploaded_to_this_item' => __( 'Uploaded to this Career', 'text_domain' ),
		'items_list'            => __( 'Career list', 'text_domain' ),
		'items_list_navigation' => __( 'Career list navigation', 'text_domain' ),
		'filter_items_list'     => __( 'Filter Career list', 'text_domain' ),
	);
	$args = array(
		'label'                 => __( 'Career', 'text_domain' ),
		'description'           => __( 'Career Description', 'text_domain' ),
		'labels'                => $labels,
		'supports'              => array( 'title', 'editor' ),
		'hierarchical'          => false,
		'public'                => true,
		'show_ui'               => true,
		'show_in_menu'          => true,
		'menu_position'         => 6,
		'show_in_admin_bar'     => true,
		'menu_icon'             => 'dashicons-businessman',
		'show_in_nav_menus'     => true,
		'can_export'            => true,
		'has_archive'           => true,
		'exclude_from_search'   => true,
		'publicly_queryable'    => true,
		'capability_type'       => 'post',
	);
	register_post_type( 'careers', $args );

}
add_action( 'init', 'custom_careers_post_type', 0 );



// remove Gutenberg

add_filter('use_block_editor_for_post', '__return_false', 10);

// redirect subscribers

// function wpdocs_my_login_redirect( $url, $request, $user ) {
//     if ( $user && is_object( $user ) && is_a( $user, 'WP_User' ) ) {
//         if ( $user->has_cap( 'administrator' ) ) {
//             $url = admin_url();
//         } else {
//             $url = home_url( '/scorecards/' );
//         }
//     }
//     return $url;
// }

// add_filter( 'login_redirect', 'wpdocs_my_login_redirect', 10, 3 );

// remove the <p> tag around iframes in the content editors.
function remove_paragraph_from_iframe( $value, $post_id, $field ) {
    if ( is_string( $value ) && strpos( $value, '<iframe' ) !== false ) {
        $pattern = '/<p>\s*(<iframe.*<\/iframe>)\s*<\/p>/i';
        $replacement = '${1}'; // Keep only the iframe tag
        
        $value = preg_replace( $pattern, $replacement, $value );
    }
    
    return $value;
}
add_filter( 'acf/format_value', 'remove_paragraph_from_iframe', 10, 3 );

// Hook into the 'init' action
add_action( 'init', 'create_vehicle_post_type', 0 );

// Create Vehicle Custom Post Type
function create_vehicle_post_type() {

    $labels = array(
        'name'                  => _x( 'Vehicles', 'Post Type General Name', 'text_domain' ),
        'singular_name'         => _x( 'Vehicle', 'Post Type Singular Name', 'text_domain' ),
        'menu_name'             => __( 'Vehicles', 'text_domain' ),
        'name_admin_bar'        => __( 'Vehicle', 'text_domain' ),
        'archives'              => __( 'Vehicle Archives', 'text_domain' ),
        'attributes'            => __( 'Vehicle Attributes', 'text_domain' ),
        'parent_item_colon'     => __( 'Parent Vehicle:', 'text_domain' ),
        'all_items'             => __( 'All Vehicles', 'text_domain' ),
        'add_new_item'          => __( 'Add New Vehicle', 'text_domain' ),
        'add_new'               => __( 'Add New', 'text_domain' ),
        'new_item'              => __( 'New Vehicle', 'text_domain' ),
        'edit_item'             => __( 'Edit Vehicle', 'text_domain' ),
        'update_item'           => __( 'Update Vehicle', 'text_domain' ),
        'view_item'             => __( 'View Vehicle', 'text_domain' ),
        'view_items'            => __( 'View Vehicles', 'text_domain' ),
        'search_items'          => __( 'Search Vehicle', 'text_domain' ),
        'not_found'             => __( 'Not found', 'text_domain' ),
        'not_found_in_trash'    => __( 'Not found in Trash', 'text_domain' ),
        'featured_image'        => __( 'Featured Image', 'text_domain' ),
        'set_featured_image'    => __( 'Set featured image', 'text_domain' ),
        'remove_featured_image' => __( 'Remove featured image', 'text_domain' ),
        'use_featured_image'    => __( 'Use as featured image', 'text_domain' ),
        'insert_into_item'      => __( 'Insert into vehicle', 'text_domain' ),
        'uploaded_to_this_item' => __( 'Uploaded to this vehicle', 'text_domain' ),
        'items_list'            => __( 'Vehicles list', 'text_domain' ),
        'items_list_navigation' => __( 'Vehicles list navigation', 'text_domain' ),
        'filter_items_list'     => __( 'Filter vehicles list', 'text_domain' ),
    );
    $args = array(
        'label'                 => __( 'Vehicle', 'text_domain' ),
        'description'           => __( 'Custom Post Type for Vehicles', 'text_domain' ),
        'labels'                => $labels,
        'supports'              => array( 'title', 'editor', 'thumbnail', 'excerpt' ),
        'taxonomies'            => array( 'category', 'post_tag' ),
        'hierarchical'          => false,
        'public'                => true,
        'show_ui'               => true,
        'show_in_menu'          => true,
        'menu_position'         => 5,
        'show_in_admin_bar'     => true,
        'show_in_nav_menus'     => true,
        'can_export'            => true,
        'has_archive'           => 'showroom',  // Enable archive page
        'exclude_from_search'   => false,
        'publicly_queryable'    => true,
        'capability_type'       => 'post',
    );
    register_post_type( 'vehicle', $args );

}

function register_body_type_taxonomy() {
    $labels = array(
        'name' => _x('Body Types', 'taxonomy general name'),
        'singular_name' => _x('Body Type', 'taxonomy singular name'),
        'search_items' => __('Search Body Types'),
        'all_items' => __('All Body Types'),
        'parent_item' => __('Parent Body Type'),
        'parent_item_colon' => __('Parent Body Type:'),
        'edit_item' => __('Edit Body Type'),
        'update_item' => __('Update Body Type'),
        'add_new_item' => __('Add New Body Type'),
        'new_item_name' => __('New Body Type Name'),
        'menu_name' => __('Body Types'),
    );

    $args = array(
        'hierarchical' => true,
        'labels' => $labels,
        'show_ui' => true,
        'show_admin_column' => true,
        'query_var' => true,
        'rewrite' => array('slug' => 'body-type'),
    );

    register_taxonomy('body_type', 'vehicle', $args);
}

add_action('init', 'register_body_type_taxonomy');

// cab type taxonomy for the vehicles
function register_cab_type_taxonomy() {
    $labels = array(
        'name' => _x('Cab Types', 'taxonomy general name'),
        'singular_name' => _x('Cab Type', 'taxonomy singular name'),
        'search_items' => __('Search Cab Types'),
        'all_items' => __('All Cab Types'),
        'parent_item' => __('Parent Cab Type'),
        'parent_item_colon' => __('Parent Cab Type:'),
        'edit_item' => __('Edit Cab Type'),
        'update_item' => __('Update Cab Type'),
        'add_new_item' => __('Add New Cab Type'),
        'new_item_name' => __('New Cab Type Name'),
        'menu_name' => __('Cab Types'),
    );

    $args = array(
        'hierarchical' => true,
        'labels' => $labels,
        'show_ui' => true,
        'show_admin_column' => true,
        'query_var' => true,
        'rewrite' => array('slug' => 'cab-type'),
    );

    register_taxonomy('cab_type', 'vehicle', $args);
}

add_action('init', 'register_cab_type_taxonomy');

// Wheelbase type taxonomy for the vehicles
function register_wheelbase_type_taxonomy() {
    $labels = array(
        'name' => _x('Wheelbase Types', 'taxonomy general name'),
        'singular_name' => _x('Wheelbase Type', 'taxonomy singular name'),
        'search_items' => __('Search Wheelbase Types'),
        'all_items' => __('All Wheelbase Types'),
        'parent_item' => __('Parent Wheelbase Type'),
        'parent_item_colon' => __('Parent Wheelbase Type:'),
        'edit_item' => __('Edit Wheelbase Type'),
        'update_item' => __('Update Wheelbase Type'),
        'add_new_item' => __('Add New Wheelbase Type'),
        'new_item_name' => __('New Wheelbase Type Name'),
        'menu_name' => __('Wheelbase Types'),
    );

    $args = array(
        'hierarchical' => true,
        'labels' => $labels,
        'show_ui' => true,
        'show_admin_column' => true,
        'query_var' => true,
        'rewrite' => array('slug' => 'wheelbase-type'), // Change 'wheelbase-type' to the desired slug
    );

    register_taxonomy('wheelbase_type', 'vehicle', $args); // Change 'wheelbase_type' to the desired taxonomy name
}

add_action('init', 'register_wheelbase_type_taxonomy');


// Fuel type taxonomy for the vehicles
function register_fuel_type_taxonomy() {
    $labels = array(
        'name' => _x('Fuel Types', 'taxonomy general name'),
        'singular_name' => _x('Fuel Type', 'taxonomy singular name'),
        'search_items' => __('Search Fuel Types'),
        'all_items' => __('All Fuel Types'),
        'parent_item' => __('Parent Fuel Type'),
        'parent_item_colon' => __('Parent Fuel Type:'),
        'edit_item' => __('Edit Fuel Type'),
        'update_item' => __('Update Fuel Type'),
        'add_new_item' => __('Add New Fuel Type'),
        'new_item_name' => __('New Fuel Type Name'),
        'menu_name' => __('Fuel Types'),
    );

    $args = array(
        'hierarchical' => true,
        'labels' => $labels,
        'show_ui' => true,
        'show_admin_column' => true,
        'query_var' => true,
        'rewrite' => array('slug' => 'fuel-type'), // Change 'fuel-type' to the desired slug
    );

    register_taxonomy('fuel_type', 'vehicle', $args); // Change 'fuel_type' to the desired taxonomy name
}

add_action('init', 'register_fuel_type_taxonomy');

// Colour taxonomy for the vehicles
function register_colour_taxonomy() {
    $labels = array(
        'name' => _x('Colours', 'taxonomy general name'),
        'singular_name' => _x('Colour', 'taxonomy singular name'),
        'search_items' => __('Search Colours'),
        'all_items' => __('All Colours'),
        'parent_item' => __('Parent Colour'),
        'parent_item_colon' => __('Parent Colour:'),
        'edit_item' => __('Edit Colour'),
        'update_item' => __('Update Colour'),
        'add_new_item' => __('Add New Colour'),
        'new_item_name' => __('New Colour Name'),
        'menu_name' => __('Colours'),
    );

    $args = array(
        'hierarchical' => true,
        'labels' => $labels,
        'show_ui' => true,
        'show_admin_column' => true,
        'query_var' => true,
        'rewrite' => array('slug' => 'colour'), // Change 'colour' to the desired slug
    );
    

    register_taxonomy('colour', 'vehicle', $args); // Change 'colour' to the desired taxonomy name
}

add_action('init', 'register_colour_taxonomy');


function get_bearer_token() {
    // NBM: tokens last about 15 minutes, so reuse one across webhook bursts and the
    // scheduled run instead of authenticating on every request.
    $cached = get_transient( 'nbm_at_token' );
    if ( is_string( $cached ) && '' !== $cached ) {
        return $cached;
    }

    // NBM: production credentials come from wp_options (POST nbm/v1/at-config) and fall
    // back to the server environment the theme originally used.
    $apiKey = nbm_at_cfg( 'key' );
    $apiSecret = nbm_at_cfg( 'secret' );
    if ( '' === $apiKey || '' === $apiSecret ) {
        $apiKey = isset( $_SERVER['API_KEY'] ) ? $_SERVER['API_KEY'] : '';
        $apiSecret = isset( $_SERVER['API_SECRET'] ) ? $_SERVER['API_SECRET'] : '';
    }

    $args = array(
        'headers' => array(
            'Content-Type' => 'application/x-www-form-urlencoded',
        ),
        'body' => array(
            'key' => $apiKey,
            'secret' => $apiSecret
        ),
    );

    // $response = wp_remote_post('https://api-sandbox.autotrader.co.uk/authenticate', $args);
    $response = wp_remote_post('https://api.autotrader.co.uk/authenticate', $args);

    if (is_wp_error($response)) {
        wp_die('Failed to retrieve token: ' . $response->get_error_message());
        return;
    }

    $http_code = wp_remote_retrieve_response_code($response);
    $body = wp_remote_retrieve_body($response);
    $result = json_decode($body);

    if ($http_code != 200) {
        wp_die("Failed to retrieve token, HTTP code: $http_code, Body: " . print_r($result, true));
        return;
    }

    if (isset($result->access_token)) {
        set_transient( 'nbm_at_token', $result->access_token, 14 * MINUTE_IN_SECONDS );
        return $result->access_token;
    } else {
        wp_die("No bearer token in response: " . print_r($result, true));
        return null;
    }
}

// ADMIN PANEL BUTTON to fetch all vehicles


function my_custom_menu_page() {
    add_menu_page('Update Vehicles', 'Update Vehicles', 'manage_options', 'fetch_vehicles', 'fetch_vehicles_page', 'dashicons-car', 8);
}
add_action('admin_menu', 'my_custom_menu_page');

// get script for when fetch vehicles button is pressed in the admin panel

// Your other functions and code

add_action('wp_ajax_fetch_vehicles', 'manual_fetch_vehicles_function');

function manual_fetch_vehicles_function() {
    error_log("Function manual_fetch_vehicles_function started");

    $bearer_token = get_bearer_token(); 
    error_log('Bearer token: ' . $bearer_token);

    $response = wp_remote_get('https://api.autotrader.co.uk/stock?advertiserId=10012129&pageSize=200', [
        'headers' => ['Authorization' => 'Bearer ' . $bearer_token]
    ]);
    $data = json_decode(wp_remote_retrieve_body($response), true);
    
    handle_vehicle_data($data);
    
    wp_die();
}

// // Your other functions and code

function handle_vehicle_data($data) {
    error_log("=== STARTING VEHICLE DATA PROCESSING ===");
    error_log("Raw data structure: " . print_r(array_keys($data), true));

    // Check if data is from GET or PUT method
    if (isset($data['results'])) {
        $vehicles = $data['results'];
        error_log("Processing GET request with " . count($vehicles) . " vehicles");
    } elseif (isset($data['data']) && isset($data['data']['vehicle'])) {
        $vehicles = [$data['data']]; // Convert single vehicle data from PUT into an array for compatibility
        error_log("Processing PUT request with single vehicle");
    } else {
        error_log("CRITICAL ERROR: Unknown data format.");
        error_log("Available keys: " . print_r(array_keys($data), true));
        return;
    }

    $api_stock_ids = [];
    error_log("Data exists, proceeding to loop through " . count($vehicles) . " vehicles.");

    foreach ($vehicles as $index => $result) {
        error_log("--- Processing vehicle #" . ($index + 1) . " ---");
        
        // Check if result has required structure
        if (!isset($result['vehicle']) || !isset($result['metadata']) || !isset($result['adverts'])) {
            error_log("SKIPPING: Missing required data structure in result #" . ($index + 1));
            error_log("Available keys: " . print_r(array_keys($result), true));
            continue;
        }

        $vehicle_data = $result['vehicle'];
        $metadata = $result['metadata'];
        $adverts = $result['adverts']['retailAdverts'];
        $stock_id = $metadata['stockId'];
        
        error_log("Stock ID: " . $stock_id);
        error_log("Vehicle Make: " . ($vehicle_data['make'] ?? 'NULL'));
        error_log("Vehicle Model: " . ($vehicle_data['model'] ?? 'NULL'));
        error_log("Vehicle Type: " . ($vehicle_data['vehicleType'] ?? 'NULL'));
        error_log("Lifecycle State: " . ($metadata['lifecycleState'] ?? 'NULL'));
        error_log("Advertiser Status: " . ($adverts['advertiserAdvert']['status'] ?? 'NULL'));

        $vehicle_make = $vehicle_data['make'];
        $vehicle_model = $vehicle_data['model'];
        $vehicle_type = $vehicle_data['vehicleType'];
        
        // FIX: Handle null derivative - use make + model as fallback
        $vehicle_derivative = $vehicle_data['derivative'];
        if (empty($vehicle_derivative)) {
            $vehicle_derivative = $vehicle_make . ' ' . $vehicle_model;
            error_log("Derivative was null, using fallback: " . $vehicle_derivative);
        }
        
        $vehicle_ownership_condition = $vehicle_data['ownershipCondition'];
        $vehicle_odometer_miles = $vehicle_data['odometerReadingMiles'];
        
        // FIX: Handle null fuelType
        $vehicle_fuel_type = $vehicle_data['fuelType'] ?? '';
        
        // FIX: Handle null cabType  
        $vehicle_cab_type = $vehicle_data['cabType'] ?? '';
        
        // FIX: Handle null wheelbaseType
        $wheelbaseType = $vehicle_data['wheelbaseType'] ?? '';
        
        $engine_capacity_cc = $vehicle_data['engineCapacityCC'];
        $vehicle_engine_capacity_cc = $engine_capacity_cc ? number_format(($engine_capacity_cc / 1000), 1) . 'L' : '';
        $transmissionType = $vehicle_data['transmissionType'];
        $supplied_price = $adverts['suppliedPrice']['amountGBP'];
        $total_price = $adverts['totalPrice']['amountGBP'];
        $body_type = $vehicle_data['bodyType'] ?? '';
        
        // FIX: Handle color - try main field first, then standard field
        $standard_colour = $vehicle_data['colour'] ?? $vehicle_data['standard']['colour'] ?? '';
        
        $media_images = $result['media']['images'];
        $api_stock_ids[] = $stock_id;
        $features = $result['features'];
        $vehicle_description = $adverts['description'];
        $plate = $vehicle_data['plate'];
        
        error_log("Processing vehicle: $vehicle_derivative (Stock ID: $stock_id)");
        error_log("Price: £" . number_format($supplied_price));

        // Check if 'advertiserAdvert' status is 'PUBLISHED'
        if ($adverts['advertiserAdvert']['status'] !== 'PUBLISHED') {
            error_log("SKIPPING: Vehicle with stockId: {$metadata['stockId']} is not published. Status: " . $adverts['advertiserAdvert']['status']);

            // Find the post with the given stockId
            $existing_posts = get_posts([
                'post_type' => 'vehicle',
                'meta_query' => [['key' => 'vehicle_id', 'value' => $stock_id]]
            ]);

            // If the post exists, delete it
            if (!empty($existing_posts)) {
                $post_id = $existing_posts[0]->ID;
                wp_delete_post($post_id, true);
                error_log("Deleted post with ID: $post_id corresponding to stockId: $stock_id");
            } else {
                error_log("No post found for stockId: $stock_id");
            }
            continue;
        }

        // Check if the vehicle is marked as SOLD
        if (isset($metadata['lifecycleState']) && ($metadata['lifecycleState'] === 'SOLD' || $metadata['lifecycleState'] === 'DELETED') ) {
            error_log("SKIPPING: Vehicle with stockId: $stock_id is SOLD/DELETED. State: " . $metadata['lifecycleState']);

            // Find the post with the given stockId
            $existing_posts = get_posts([
                'post_type' => 'vehicle',
                'meta_query' => [['key' => 'vehicle_id', 'value' => $stock_id]]
            ]);

            // If the post exists, delete it
            if (!empty($existing_posts)) {
                $post_id = $existing_posts[0]->ID;
                wp_delete_post($post_id, true);
                error_log("Deleted post with ID: $post_id corresponding to stockId: $stock_id");
            } else {
                error_log("No post found for stockId: $stock_id");
            }
            continue;
        }

        error_log("PROCEEDING: Vehicle passed all checks, attempting to create/update post");

        $existing_posts = get_posts([
            'post_type' => 'vehicle',
            'meta_query' => [['key' => 'vehicle_id', 'value' => $stock_id]]
        ]);

        error_log("Existing posts found: " . count($existing_posts));

        if (!empty($existing_posts)) {
            $post_id = $existing_posts[0]->ID;
            error_log("Updating existing post ID: " . $post_id);
        } else {
            error_log("Creating new post with title: " . $vehicle_derivative);
            $post_id = wp_insert_post([
                'post_title' => $vehicle_derivative,
                // NBM: descriptive address (used-man-tge-...-for-sale-<stock>), see nbm_vehicle_slug_from().
                'post_name' => function_exists('nbm_vehicle_slug_from') ? nbm_vehicle_slug_from($vehicle_make, $vehicle_model, $vehicle_derivative, $vehicle_ownership_condition, $body_type, $stock_id) : '',
                'post_type' => 'vehicle',
                'post_status' => 'publish'
            ]);
            
            if (is_wp_error($post_id)) {
                error_log("CRITICAL ERROR: Failed to create post - " . $post_id->get_error_message());
                continue;
            } else {
                error_log("SUCCESS: Created new post with ID: " . $post_id);
            }
        }
        
        // Update the post title if post already exists and it has been changed in the Autotrader login
        if ($post_id && !empty($existing_posts)) {
            $update_result = wp_update_post([
                'ID' => $post_id,
                'post_title' => $vehicle_derivative
            ]);
            
            if (is_wp_error($update_result)) {
                error_log("ERROR: Failed to update post title - " . $update_result->get_error_message());
            } else {
                error_log("SUCCESS: Updated post title to: " . $vehicle_derivative);
            }
        }

        if ($post_id) {
            error_log("Post ID confirmed: " . $post_id . " - Proceeding with meta data");

            $meta_data = [
                'vehicle_id' => $stock_id,
                'make' => $vehicle_make,
                'model' => $vehicle_model,
                'vehicle_type' => $vehicle_type,
                'condition' => $vehicle_ownership_condition,
                'mileage' => $vehicle_odometer_miles,
                'plate' => $plate,
                'fuel_type' => $vehicle_fuel_type,
                'cab_type' => $vehicle_cab_type,
                'wheelbase_type' => $wheelbaseType,
                'engine_size' => $vehicle_engine_capacity_cc,
                'transmission' => $transmissionType,
                'supplied_price' => $supplied_price,
                'total_price' => $total_price,
                'body_type' => $body_type,
                'colour' => $standard_colour,
                'vehicle_description' => $vehicle_description
            ];

            foreach ($meta_data as $key => $value) {
                $update_result = update_post_meta($post_id, $key, $value);
                error_log("Updated meta $key with value: $value (Result: " . ($update_result ? 'SUCCESS' : 'FAILED') . ")");
            }

            $taxonomy_terms = [
                'fuel_type' => $vehicle_fuel_type,
                'wheelbase_type' => $wheelbaseType,
                'cab_type' => $vehicle_cab_type,
                'body_type' => $body_type,
                'colour' => $standard_colour,
            ];

            foreach ($taxonomy_terms as $taxonomy => $term) {
                // Only process if term is not empty
                if (!empty($term)) {
                    if (!term_exists($term, $taxonomy)) {
                        $term_result = wp_insert_term($term, $taxonomy);
                        if (is_wp_error($term_result)) {
                            error_log("ERROR: Failed to create taxonomy term '$term' for '$taxonomy' - " . $term_result->get_error_message());
                        } else {
                            error_log("SUCCESS: Created taxonomy term '$term' for '$taxonomy'");
                        }
                    }
                    $set_result = wp_set_object_terms($post_id, $term, $taxonomy, false);
                    if (is_wp_error($set_result)) {
                        error_log("ERROR: Failed to set taxonomy '$taxonomy' to '$term' - " . $set_result->get_error_message());
                    } else {
                        error_log("SUCCESS: Set taxonomy $taxonomy to: $term");
                    }
                } else {
                    error_log("SKIPPING: Empty taxonomy term for: $taxonomy");
                }
            }

            // Handle images
            error_log("Processing " . count($media_images) . " images");
            
            // First, clear any existing rows in the 'gallery_images' repeater
            if (have_rows('gallery_images', $post_id)) {
                delete_field('gallery_images', $post_id);
                error_log("Cleared existing gallery images");
            }

            foreach ($media_images as $image_index => $image) {
                $image_url = $image['href'];
                $add_result = add_row('gallery_images', ['image_link' => $image_url], $post_id);
                error_log("Added image #" . ($image_index + 1) . ": " . ($add_result ? 'SUCCESS' : 'FAILED'));
            }

            // Handle features
            error_log("Processing " . count($features) . " features");
            
            if (have_rows('vehicle_features', $post_id)) {
                delete_field('vehicle_features', $post_id);
                error_log("Cleared existing vehicle features");
            }

            // Add the new feature data
            foreach ($features as $feature_index => $feature) {
                $feature_name = $feature['name'];
                $feature_type = $feature['type'];

                $result = add_row('vehicle_features', [
                    'feature_name' => $feature_name,
                    'feature_description' => $feature_type
                ], $post_id);

                if (!$result) {
                    error_log("FAILED to add feature #" . ($feature_index + 1) . ": $feature_name");
                } else {
                    error_log("SUCCESS: Added feature #" . ($feature_index + 1) . ": $feature_name");
                }
            }
            
            error_log("=== COMPLETED PROCESSING VEHICLE: $vehicle_derivative ===");

        } else {
            error_log("CRITICAL ERROR: Post ID not generated for stock_id: $stock_id");
            error_log("Vehicle data: " . print_r($vehicle_data, true));
        }   
    }

    error_log("=== FINISHED PROCESSING ALL VEHICLES ===");
    error_log("Total vehicles processed: " . count($vehicles));
    error_log("API Stock IDs collected: " . print_r($api_stock_ids, true));
}

function delete_posts_not_in_api_response($api_stock_ids) {
    $existing_posts = get_posts([
        'post_type' => 'vehicle',
        'numberposts' => -1,
        'meta_key' => 'vehicle_id',
    ]);

    foreach ($existing_posts as $post) {
        $post_stock_id = get_post_meta($post->ID, 'vehicle_id', true);

        // If the stock_id of the post is not in the API response, delete the post
        if (!in_array($post_stock_id, $api_stock_ids)) {
            wp_delete_post($post->ID, true); // Set the second parameter to true to force deletion permanently
        }
    }
}

function my_custom_sorting($query) {
    if (!is_admin() && $query->is_main_query() && $query->is_post_type_archive('vehicle')) {
        if (isset($_GET['orderby'])) {
            $orderby = sanitize_key($_GET['orderby']);
            
            if ($orderby === 'date') {
                $query->set('orderby', 'date');
                $query->set('order', 'DESC');
            } elseif ($orderby === 'price_low_high') {
                $query->set('meta_key', 'supplied_price');
                $query->set('orderby', 'meta_value_num');
                $query->set('order', 'ASC');
            } elseif ($orderby === 'price_high_low') {
                $query->set('meta_key', 'supplied_price');
                $query->set('orderby', 'meta_value_num');
                $query->set('order', 'DESC');
            }
        }
    }
}
add_action('pre_get_posts', 'my_custom_sorting');

function enqueue_admin_scripts($hook) {
    if ('toplevel_page_fetch_vehicles' !== $hook) {
        return;
    }
    wp_enqueue_script('my_custom_script', get_template_directory_uri() . '/js/admin-fetch-vehicles.js', array('jquery'));
}
add_action('admin_enqueue_scripts', 'enqueue_admin_scripts');

function fetch_vehicles_page() {
    ?>
    <div class="wrap">
        <h1>Update Vehicles from Autotrader</h1>

        <p>This button should be clicked any time that you make any updates to vehicles in Autotrader.</p>
        <p>Whether it is a new vehicle being added, one being deleted, or an existing vehicle being updated.</p>

        <button style="cursor:pointer;margin-top: 3rem;font-size: 24px;padding: 2rem;" id="fetch-vehicles-button">Update Now</button>


    </div>
    <?php
}

// Function to verify the AutoTrader-Signature header
function verify_autotrader_signature( WP_REST_Request $request ) {
    // Your secret key for 'AutoTrader-Signature' header, provided by Auto Trader
    // NBM: the signing secret lives in wp_options (POST nbm/v1/at-config), never in this file.
    $your_secret_key = nbm_at_cfg( 'webhook_secret' );
    if ( '' === $your_secret_key ) {
        return false;
    }

    // Get the 'AutoTrader-Signature' header
    $autotraderSignatureHeader = $request->get_header('AutoTrader-Signature');

    // Extract the 't' and 'v1' values from the header
    preg_match('/t=([0-9]+)/', $autotraderSignatureHeader, $tMatches);
    preg_match('/v1=([a-fA-F0-9]+)/', $autotraderSignatureHeader, $v1Matches);
    $timeValue = $tMatches[1] ?? '';
    $receivedHash = $v1Matches[1] ?? '';

    // Get the raw payload
    $payload = $request->get_body();

    // Create the string to be hashed
    $stringToHash = $timeValue . '.' . $payload;

    // Calculate the HMAC SHA256 hash of the string
    $calculatedHmac = hash_hmac('sha256', $stringToHash, $your_secret_key);

    // Compare the calculated HMAC with the received hash
    return hash_equals($calculatedHmac, $receivedHash);
}

// NBM: private audit log for AutoTrader activity. The API licence (clause 9.3)
// requires records of API access and data use, but the data itself must not be
// published, so this keeps one compact line per event (no payload) outside the
// public web root. The theme previously appended every raw webhook body to
// ABSPATH/put_file.log, which was publicly downloadable.
function nbm_at_private_log_dir() {
    foreach ( array( dirname( ABSPATH ) . '/nbm-private-logs', WP_CONTENT_DIR . '/nbm-private-logs' ) as $dir ) {
        if ( ! is_dir( $dir ) ) { wp_mkdir_p( $dir ); }
        if ( is_dir( $dir ) && is_writable( $dir ) ) {
            if ( 0 === strpos( $dir, WP_CONTENT_DIR ) && ! file_exists( $dir . '/.htaccess' ) ) {
                file_put_contents( $dir . '/.htaccess', "Require all denied\nDeny from all\n" );
                file_put_contents( $dir . '/index.php', "<?php // Silence.\n" );
            }
            return $dir;
        }
    }
    return '';
}

function nbm_at_audit_log( $event, array $fields = array() ) {
    $dir = nbm_at_private_log_dir();
    if ( '' === $dir ) { return; }
    $file = $dir . '/autotrader-audit.log';
    if ( file_exists( $file ) && filesize( $file ) > 5 * 1024 * 1024 ) {
        @rename( $file, $file . '.' . gmdate( 'Ymd-His' ) );
    }
    $line = gmdate( 'c' ) . ' ' . $event;
    foreach ( $fields as $k => $v ) {
        $line .= ' ' . $k . '=' . ( is_scalar( $v ) || null === $v ? var_export( $v, true ) : wp_json_encode( $v ) );
    }
    file_put_contents( $file, $line . "\n", FILE_APPEND | LOCK_EX );
}

// Webhook handler: process the stock change, record it, acknowledge.
function noop_callback( WP_REST_Request $request ) {
    $json_data = $request->get_json_params();

    if (!empty($json_data)) {
        handle_vehicle_data($json_data);
    }

    $d = ( is_array( $json_data ) && isset( $json_data['data'] ) && is_array( $json_data['data'] ) ) ? $json_data['data'] : array();
    nbm_at_audit_log( 'webhook', array(
        'id'        => isset( $json_data['id'] ) ? $json_data['id'] : null,
        'type'      => isset( $json_data['type'] ) ? $json_data['type'] : null,
        'stockId'   => isset( $d['metadata']['stockId'] ) ? $d['metadata']['stockId'] : null,
        'lifecycle' => isset( $d['metadata']['lifecycleState'] ) ? $d['metadata']['lifecycleState'] : null,
        'status'    => isset( $d['adverts']['retailAdverts']['advertiserAdvert']['status'] ) ? $d['adverts']['retailAdverts']['advertiserAdvert']['status'] : null,
        'bytes'     => strlen( (string) $request->get_body() ),
    ) );

    return new WP_REST_Response('Success', 200);
}

// Your existing rest_api_init action
add_action('rest_api_init', function () {
    register_rest_route('autotrader/v1', '/fetch_vehicles/', [
        'methods' => 'PUT',
        'callback' => 'noop_callback',
        'permission_callback' => 'verify_autotrader_signature'
    ]);
});

// 404 redirect for any deleted vehicle just in case it has been indexed. Nice frickin redirect

function redirect_404_vehicle_to_showroom() {
    // Check if this is a 404 and if the queried object is of post type 'vehicle'
    if (is_404() && get_query_var('post_type') === 'vehicle') {
        // Redirect to the /showroom page
        wp_redirect(home_url('/showroom/'), 301); // 301 is the status code for 'Moved Permanently'
        exit;
    }
}
add_action('template_redirect', 'redirect_404_vehicle_to_showroom');
// NBM: when this theme is activated under a new folder name (deploy tool
// creates suffixed copies), carry over the previous theme's settings so
// menus, logo and customizer CSS survive the switch.
add_action('after_switch_theme', function ($old_name, $old_theme = null) {
    $new = get_option('stylesheet');
    $src = ($old_theme instanceof WP_Theme) ? $old_theme->get_stylesheet() : 'holdens';
    if (!$src || $src === $new) { return; }
    $mods = get_option('theme_mods_' . $src);
    if (is_array($mods)) { update_option('theme_mods_' . $new, $mods); }
    if (function_exists('wp_get_custom_css')) {
        $css = wp_get_custom_css($src);
        if ($css) { wp_update_custom_css_post($css, ['stylesheet' => $new]); }
    }
}, 10, 2);

// NBM: expose ACF field groups via the REST API (raw/light format) so page
// content can be managed programmatically with an application password.
add_filter('acf/load_field_group', function ($group) {
    $group['show_in_rest'] = 1;
    return $group;
});
add_filter('acf/settings/rest_api_format', function () {
    return 'light';
});

/* ==========================================================================
   North Bear Media — SEO layer
   Added 2026-09. Titles, descriptions and structured data for the vehicle
   stock and the three branches. Nothing here changes visible page content.
   ========================================================================== */

/**
 * Expose Yoast's per-page fields to the REST API (owner-level only) so SEO
 * settings can be managed programmatically rather than page by page.
 */
add_action('init', function () {
    $keys = array(
        '_yoast_wpseo_title',
        '_yoast_wpseo_metadesc',
        '_yoast_wpseo_meta-robots-noindex',
        '_yoast_wpseo_meta-robots-nofollow',
        '_yoast_wpseo_canonical',
        '_yoast_wpseo_focuskw',
    );
    foreach (array('page', 'post', 'vehicle') as $type) {
        foreach ($keys as $key) {
            register_post_meta($type, $key, array(
                'type'          => 'string',
                'single'        => true,
                'show_in_rest'  => true,
                'auth_callback' => function () { return current_user_can('manage_options'); },
            ));
        }
    }
});

/** Safe ACF read: returns a trimmed string whatever the field type. */
function nbm_f($key, $post_id = null) {
    if (!function_exists('get_field')) { return ''; }
    $v = get_field($key, $post_id);
    if (is_array($v)) { $v = reset($v); }
    if (is_object($v)) { return ''; }
    return trim((string) $v);
}

/** "MAN TGE 2.0 3140d LION XC ..." — make and model first, as buyers search. */
function nbm_vehicle_label($post_id) {
    $make  = trim((string) nbm_f('make', $post_id));
    $model = trim((string) nbm_f('model', $post_id));
    $title = trim((string) get_the_title($post_id));
    // AutoTrader sometimes repeats the make and model in the derivative ("MAN TGE Camper"
    // with model "TGE Camper"), which doubled up in headings. Drop the repeat.
    if ($make !== '' && 0 === stripos($title . ' ', $make . ' ')) { $title = trim(substr($title, strlen($make))); }
    if ($model !== '' && 0 === stripos($title . ' ', $model . ' ')) { $title = trim(substr($title, strlen($model))); }
    $bits = array_filter(array($make, $model, $title));
    return trim(preg_replace('/\s+/', ' ', implode(' ', $bits)));
}

/**
 * Vehicle title tags previously omitted the make and model entirely, so stock
 * was invisible for "MAN TGE" style searches. The H1 always had them.
 */
add_filter('wpseo_title', function ($title) {
    if (!is_singular('vehicle')) { return $title; }
    $id    = get_queried_object_id();
    $label = nbm_vehicle_label($id);
    if ($label === '') { return $title; }
    $cond  = ucfirst(strtolower(nbm_f('condition', $id)));
    // NBM 1.3.1: "Used MAN TGE ... for Sale", matching how buyers search.
    return trim(($cond === 'New' || $cond === 'Used' ? $cond . ' ' : '') . $label) . ' for Sale | ' . get_bloginfo('name');
}, 20);

/** Vehicle meta descriptions, generated from the live stock data. */
add_filter('wpseo_metadesc', function ($desc) {
    if (!is_singular('vehicle')) { return $desc; }
    $id    = get_queried_object_id();
    $label = nbm_vehicle_label($id);
    if ($label === '') { return $desc; }

    $parts = array();
    $price = preg_replace('/[^0-9.]/', '', nbm_f('supplied_price', $id));
    if ($price !== '') {
        $parts[] = '£' . number_format((float) $price) . (nbm_price_plus_vat($id) ? ' + VAT' : '');
    }
    $miles = preg_replace('/[^0-9]/', '', nbm_f('mileage', $id));
    if ($miles !== '') { $parts[] = number_format((int) $miles) . ' miles'; }
    foreach (array('transmission', 'engine_size', 'registered') as $k) {
        $v = nbm_f($k, $id);
        if ($v !== '') { $parts[] = $v; }
    }

    $out = $label . ' for sale at Steadplan.';
    if ($parts) { $out .= ' ' . implode('. ', array_slice($parts, 0, 4)) . '.'; }
    $out .= ' Commercial vehicle sales, leasing and maintenance in Leeds, Rochdale and Burnley.';

    if (function_exists('mb_substr') && mb_strlen($out) > 158) {
        $cut = mb_substr($out, 0, 155);
        $sp  = mb_strrpos($cut, ' ');
        if ($sp !== false) { $cut = mb_substr($cut, 0, $sp); }
        $out = rtrim($cut, " ,.;:-") . '.';
    }
    return $out;
}, 20);

/** The three branches, used for local structured data. */
function nbm_branches() {
    return array(
        array('name' => 'Steadplan Leeds',    'street' => 'Whitehall Industrial Estate, Ashfield Way', 'city' => 'Leeds',  'postcode' => 'LS12 5JB', 'phone' => '+441132797901'),
        array('name' => 'Steadplan Rochdale', 'street' => 'The Old Railway Yard, Fishwick Street',     'city' => 'Rochdale', 'postcode' => 'OL16 5NA', 'phone' => '+441706868668'),
        array('name' => 'Steadplan Burnley',  'street' => 'Lomeshaye Industrial Estate, Kirby Road',   'city' => 'Nelson',  'postcode' => 'BB9 6RS',  'phone' => '+441282611616'),
    );
}

/**
 * Structured data. Google gets no machine-readable description of the stock or
 * the branches otherwise, which is what rich results and local packs run on.
 */
add_action('wp_head', function () {
    $graph = array();

    if (is_singular('vehicle')) {
        $id    = get_queried_object_id();
        $label = nbm_vehicle_label($id);
        $car   = array(
            '@type' => 'Car',
            '@id'   => get_permalink($id) . '#vehicle',
            'name'  => $label,
            'url'   => get_permalink($id),
        );
        $map = array(
            'make'          => 'brand',
            'model'         => 'model',
            'vehicle_type'  => 'bodyType',
            'transmission'  => 'vehicleTransmission',
            'condition'     => 'itemCondition',
        );
        foreach ($map as $field => $prop) {
            $v = nbm_f($field, $id);
            if ($v !== '') { $car[$prop] = $v; }
        }
        // 1.4.0: schema.org wants NewCondition / UsedCondition, not the feed's raw "NEW".
        if (isset($car['itemCondition'])) {
            $cond = nbm_schema_condition($id);
            if ($cond) { $car['itemCondition'] = $cond; } else { unset($car['itemCondition']); }
        }
        $desc = nbm_f('vehicle_description', $id);
        if ($desc !== '') { $car['description'] = wp_strip_all_tags($desc); }

        $miles = preg_replace('/[^0-9]/', '', nbm_f('mileage', $id));
        if ($miles !== '') {
            $car['mileageFromOdometer'] = array('@type' => 'QuantitativeValue', 'value' => (int) $miles, 'unitCode' => 'SMI');
        }
        if (has_post_thumbnail($id)) {
            $car['image'] = get_the_post_thumbnail_url($id, 'large');
        }
        $price = preg_replace('/[^0-9.]/', '', nbm_f('supplied_price', $id));
        if ($price !== '') {
            $car['offers'] = array(
                '@type'         => 'Offer',
                'price'         => (float) $price,
                'priceCurrency' => 'GBP',
                'availability'  => 'https://schema.org/InStock',
                'url'           => get_permalink($id),
                'priceSpecification' => array(
                    '@type' => 'PriceSpecification', 'price' => (float) $price, 'priceCurrency' => 'GBP',
                    'valueAddedTaxIncluded' => ! nbm_price_plus_vat($id),
                ),
                'seller'        => array('@type' => 'AutoDealer', 'name' => 'Steadplan'),
            );
        }
        $graph[] = $car;
    }

    // 1.4.0: the same full branch details each branch page carries, under that page's id.
    if (is_front_page() || is_page('contact')) {
        foreach (array_keys(nbm_branch_pages()) as $bid) {
            $d = nbm_branch_dealer($bid);
            if ($d) { $graph[] = $d; }
        }
    }

    if (!$graph) { return; }
    echo "\n" . '<script type="application/ld+json">'
        . wp_json_encode(array('@context' => 'https://schema.org', '@graph' => $graph),
                         JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)
        . '</script>' . "\n";
}, 30);

// NBM: scheduled AutoTrader stock sync.
// The theme shipped with only a manual wp-admin button and a per-vehicle webhook,
// so the showroom went stale whenever nobody pressed the button (stock had not
// moved since 2 July 2026). This adds an hourly run plus an authenticated REST
// trigger. It reuses the theme's own get_bearer_token()/handle_vehicle_data()
// rather than reimplementing the sync, so a scheduled run behaves exactly like
// the button.
// NBM: AutoTrader credentials live in wp_options, never in theme files, so the theme can
// be deployed without carrying secrets. Production: option nbm_autotrader_config (key,
// secret, webhook_secret) set via POST nbm/v1/at-config. Sandbox: option nbm_at_sb_config,
// shared with the sandbox-check plugin.
function nbm_at_cfg( $name, $sandbox = false ) {
    $cfg = get_option( $sandbox ? 'nbm_at_sb_config' : 'nbm_autotrader_config', array() );
    return ( is_array( $cfg ) && isset( $cfg[ $name ] ) ) ? trim( (string) $cfg[ $name ] ) : '';
}

function nbm_autotrader_sync_run( $dry = false, $sandbox = false ) {
    if ( ! function_exists( 'get_bearer_token' ) || ! function_exists( 'handle_vehicle_data' ) ) {
        return new WP_Error( 'nbm_missing', 'AutoTrader sync functions unavailable' );
    }

    // Sandbox credentials are a separate account on a separate host, and sandbox
    // stock is not Steadplan's stock, so a sandbox run is ALWAYS a dry run.
    if ( $sandbox ) {
        $dry = true;
        $sb_key    = nbm_at_cfg( 'key', true );
        $sb_secret = nbm_at_cfg( 'secret', true );
        if ( '' === $sb_key || '' === $sb_secret ) {
            return new WP_Error( 'nbm_no_sandbox', 'Sandbox credentials not configured (POST nbm/v1/at-sb-config)' );
        }
        $auth = wp_remote_post( 'https://api-sandbox.autotrader.co.uk/authenticate', array(
            'headers' => array( 'Content-Type' => 'application/x-www-form-urlencoded' ),
            'body'    => array( 'key' => $sb_key, 'secret' => $sb_secret ),
            'timeout' => 30,
        ) );
        if ( is_wp_error( $auth ) ) {
            return $auth;
        }
        $auth_body = json_decode( wp_remote_retrieve_body( $auth ) );
        if ( 200 !== (int) wp_remote_retrieve_response_code( $auth ) || empty( $auth_body->access_token ) ) {
            return new WP_Error( 'nbm_sandbox_auth', 'Sandbox auth failed, HTTP ' . wp_remote_retrieve_response_code( $auth ) . ': ' . wp_remote_retrieve_body( $auth ) );
        }
        $token = $auth_body->access_token;
        $host  = 'https://api-sandbox.autotrader.co.uk';
    } else {
        $token = get_bearer_token(); // wp_die()s if AutoTrader auth fails, which aborts before any write
        if ( empty( $token ) ) {
            return new WP_Error( 'nbm_no_token', 'No AutoTrader bearer token' );
        }
        $host = 'https://api.autotrader.co.uk';
    }

    $response = wp_remote_get(
        $host . '/stock?advertiserId=10012129&pageSize=200',
        array(
            'headers' => array( 'Authorization' => 'Bearer ' . $token ),
            'timeout' => 60,
        )
    );
    if ( is_wp_error( $response ) ) {
        update_option( 'nbm_autotrader_last_error', $response->get_error_message() );
        return $response;
    }

    $code = wp_remote_retrieve_response_code( $response );
    $data = json_decode( wp_remote_retrieve_body( $response ), true );

    // Only hand over a payload in the shape handle_vehicle_data() expects. A partial
    // or error response must never reach the sync, because it deletes vehicles that
    // the feed reports as sold.
    if ( 200 !== (int) $code || ! isset( $data['results'] ) || ! is_array( $data['results'] ) ) {
        update_option( 'nbm_autotrader_last_error', 'Unexpected stock response, HTTP ' . $code );
        return new WP_Error( 'nbm_bad_payload', 'Unexpected stock response, HTTP ' . $code . ': ' . substr( wp_remote_retrieve_body( $response ), 0, 300 ) );
    }

    $count = count( $data['results'] );

    if ( $dry ) {
        // Report what the feed holds without creating, updating or deleting anything.
        $sample = array();
        foreach ( array_slice( $data['results'], 0, 5 ) as $r ) {
            $v        = isset( $r['vehicle'] ) ? $r['vehicle'] : array();
            $sample[] = trim( ( isset( $v['make'] ) ? $v['make'] : '' ) . ' ' . ( isset( $v['model'] ) ? $v['model'] : '' ) . ' ' . ( isset( $v['derivative'] ) ? $v['derivative'] : '' ) );
        }
        return array(
            'dry'          => true,
            'sandbox'      => (bool) $sandbox,
            'count'        => $count,
            'totalResults' => isset( $data['totalResults'] ) ? $data['totalResults'] : null,
            'sample'       => $sample,
        );
    }

    handle_vehicle_data( $data );

    $pruned = nbm_autotrader_prune_missing( $data );
    nbm_at_audit_log( 'stock_prune', $pruned );
    update_option( 'nbm_autotrader_last_prune', $pruned + array( 'at' => current_time( 'mysql' ) ), false );

    nbm_at_audit_log( 'stock_pull', array( 'host' => $host, 'count' => $count ) );
    update_option( 'nbm_autotrader_last_sync', current_time( 'mysql' ) );
    update_option( 'nbm_autotrader_last_count', $count );
    delete_option( 'nbm_autotrader_last_error' );
    return $count;
}

// NBM: after a full reconcile, move vans AutoTrader no longer lists to the Trash.
// handle_vehicle_data() only removes vans the feed still reports as sold or
// unpublished, so a van that left the feed altogether stayed on the site for good
// (the Holdens-era Maxus duplicate, Nov 2026). Trash, not delete, so a mistake can
// be restored from Vehicles > Trash. Vans with no AutoTrader stock id are left alone.
function nbm_autotrader_prune_missing( $data ) {
    $total = isset( $data['totalResults'] ) ? (int) $data['totalResults'] : -1;
    $feed  = array();
    foreach ( $data['results'] as $r ) {
        if ( ! empty( $r['metadata']['stockId'] ) ) {
            $feed[] = (string) $r['metadata']['stockId'];
        }
    }
    // Only act on a complete feed: every record has a stock id and nothing was cut off by paging.
    if ( count( $feed ) < 10 || count( $feed ) !== count( $data['results'] ) || ( $total >= 0 && $total !== count( $data['results'] ) ) ) {
        return array( 'skipped' => 'incomplete feed', 'feed' => count( $feed ), 'total' => $total );
    }

    $published = get_posts( array( 'post_type' => 'vehicle', 'post_status' => 'publish', 'numberposts' => -1, 'fields' => 'ids' ) );
    $missing   = array();
    foreach ( $published as $id ) {
        $sid = (string) get_post_meta( $id, 'vehicle_id', true );
        if ( '' !== $sid && ! in_array( $sid, $feed, true ) ) {
            $missing[] = $id;
        }
    }
    // A big drop means something is wrong with the feed, not that the stock sold overnight.
    if ( count( $missing ) > max( 3, (int) floor( count( $published ) * 0.2 ) ) ) {
        return array( 'skipped' => 'too many missing', 'missing' => count( $missing ), 'published' => count( $published ) );
    }

    foreach ( $missing as $id ) {
        wp_trash_post( $id );
    }
    return array( 'trashed' => $missing );
}

add_action( 'nbm_autotrader_sync', 'nbm_autotrader_sync_run' );

add_action( 'init', function () {
    // Real-time updates come via the webhook. AutoTrader (Integration Management,
    // 24 Sep 2026) advised a baseline Stock API pull no more than once a day, so the
    // full reconcile runs daily.
    $next = wp_next_scheduled( 'nbm_autotrader_sync' );
    if ( $next && 'daily' !== wp_get_schedule( 'nbm_autotrader_sync' ) ) {
        wp_clear_scheduled_hook( 'nbm_autotrader_sync' );
        $next = false;
    }
    if ( ! $next ) {
        wp_schedule_event( time() + 300, 'daily', 'nbm_autotrader_sync' );
    }
} );

// Authenticated trigger, so a sync can be forced without logging in to wp-admin.
// The admin button posts to admin-ajax, which application passwords cannot reach.
add_action( 'rest_api_init', function () {
    register_rest_route( 'nbm/v1', '/sync-vehicles', array(
        'methods'             => 'POST',
        'permission_callback' => function () { return current_user_can( 'manage_options' ); },
        'callback'            => function ( $request ) {
            $dry     = '1' === (string) $request->get_param( 'dry' );
            $sandbox = '1' === (string) $request->get_param( 'sandbox' );
            $result  = nbm_autotrader_sync_run( $dry, $sandbox );
            if ( is_wp_error( $result ) ) {
                return new WP_REST_Response( array( 'ok' => false, 'error' => $result->get_error_message() ), 500 );
            }
            if ( is_array( $result ) ) {
                return array_merge( array( 'ok' => true ), $result );
            }
            return array(
                'ok'        => true,
                'synced'    => $result,
                'last_sync' => get_option( 'nbm_autotrader_last_sync' ),
                'vehicles'  => (int) wp_count_posts( 'vehicle' )->publish,
            );
        },
    ) );
    register_rest_route( 'nbm/v1', '/sync-status', array(
        'methods'             => 'GET',
        'permission_callback' => function () { return current_user_can( 'manage_options' ); },
        'callback'            => function () {
            return array(
                'last_sync'  => get_option( 'nbm_autotrader_last_sync' ),
                'last_count' => get_option( 'nbm_autotrader_last_count' ),
                'last_error' => get_option( 'nbm_autotrader_last_error' ),
                'next_run'   => wp_next_scheduled( 'nbm_autotrader_sync' ),
                'vehicles'   => (int) wp_count_posts( 'vehicle' )->publish,
            );
        },
    ) );
    // Production credentials. GET reports only whether each value is set, never the value.
    register_rest_route( 'nbm/v1', '/at-config', array(
        array(
            'methods'             => 'GET',
            'permission_callback' => function () { return current_user_can( 'manage_options' ); },
            'callback'            => function () {
                return array(
                    'key'            => '' !== nbm_at_cfg( 'key' ),
                    'secret'         => '' !== nbm_at_cfg( 'secret' ),
                    'webhook_secret' => '' !== nbm_at_cfg( 'webhook_secret' ),
                    'env_key'        => ! empty( $_SERVER['API_KEY'] ),
                );
            },
        ),
        array(
            'methods'             => 'POST',
            'permission_callback' => function () { return current_user_can( 'manage_options' ); },
            'callback'            => function ( $request ) {
                $cfg = get_option( 'nbm_autotrader_config', array() );
                if ( ! is_array( $cfg ) ) { $cfg = array(); }
                foreach ( array( 'key', 'secret', 'webhook_secret' ) as $k ) {
                    $v = $request->get_param( $k );
                    if ( null !== $v ) { $cfg[ $k ] = trim( (string) $v ); }
                }
                update_option( 'nbm_autotrader_config', $cfg, false );
                delete_transient( 'nbm_at_token' );
                return array( 'ok' => true, 'set' => array_keys( array_filter( $cfg ) ) );
            },
        ),
    ) );
} );

// NBM: Hostinger server (LiteSpeed) page cache rules. Stock changes with every
// AutoTrader webhook, so the showroom, van pages, vehicle filters and search are
// never cached, nor is anything a logged-in user sees. Other pages are cached for an
// hour, and any content change (including the AutoTrader sync) sends a purge. There
// is no cache plugin, so the theme marks pages cacheable itself: without that header
// Hostinger's cache switch caches nothing.
add_action( 'template_redirect', function () {
    if ( headers_sent() ) {
        return;
    }
    $method = isset( $_SERVER['REQUEST_METHOD'] ) ? $_SERVER['REQUEST_METHOD'] : 'GET';
    if ( is_user_logged_in() || is_search() || is_404() || is_preview() || ! in_array( $method, array( 'GET', 'HEAD' ), true )
        || is_post_type_archive( 'vehicle' ) || is_singular( 'vehicle' )
        || is_tax( array( 'fuel_type', 'wheelbase_type', 'cab_type', 'body_type', 'colour' ) ) ) {
        header( 'X-LiteSpeed-Cache-Control: no-cache' );
        return;
    }
    header( 'X-LiteSpeed-Cache-Control: public,max-age=3600' );
}, 0 );

function nbm_purge_page_cache() {
    if ( ! headers_sent() ) {
        header( 'X-LiteSpeed-Purge: *' );
    }
}
add_action( 'save_post', function ( $id, $post ) {
    if ( wp_is_post_revision( $id ) || wp_is_post_autosave( $id ) ) {
        return;
    }
    if ( 'publish' === $post->post_status || 'vehicle' === $post->post_type ) {
        nbm_purge_page_cache();
    }
}, 10, 2 );
add_action( 'trashed_post', 'nbm_purge_page_cache' );
add_action( 'deleted_post', 'nbm_purge_page_cache' );
// NBM 1.5.3: Hostinger's "clear cache" does not empty this page cache, so after a theme deploy
// the first request that reaches PHP (any uncached page, such as the showroom) purges it once.
add_action( 'send_headers', function () {
    $ver = wp_get_theme()->get( 'Version' );
    if ( ! $ver || get_option( 'nbm_purged_theme_ver' ) === $ver ) {
        return;
    }
    update_option( 'nbm_purged_theme_ver', $ver, true );
    nbm_purge_page_cache();
} );

// ═══ NBM 1.3.0: search visibility pack (Dec 2026) ═══════════════════════════
// Hal's ask on 9 Dec: rank for MAN TGE searches, not just "Steadplan".

/**
 * AutoTrader photo at a fixed size. Their links carry a {resize} placeholder; left
 * unfilled, every request 301-redirects to the full-size original (~550 KB). Sized
 * links return the photo directly (800x600 is ~80 KB).
 */
// 1.3.11: width-only sizes (w600, w800, w1024) keep each photo's own shape. Box sizes
// such as w480h360 pad wide (16:9) photos with white bars to fit 4:3.
function nbm_at_img( $url, $size = 'w800' ) {
    return str_replace( array( '{resize}', '%7Bresize%7D', '%7bresize%7d' ), $size, (string) $url );
}

/** All gallery photo links for a van, in order. */
function nbm_vehicle_photos( $post_id ) {
    // get_field (not have_rows) so this never disturbs a template's own row loop.
    $rows = function_exists( 'get_field' ) ? get_field( 'gallery_images', $post_id ) : array();
    $out  = array();
    foreach ( is_array( $rows ) ? $rows : array() as $r ) {
        if ( ! empty( $r['image_link'] ) ) { $out[] = $r['image_link']; }
    }
    return $out;
}

/** "Used MAN TGE 2.0 3180d Biturbo LION XC Auto 4WD ... panel van, white (photo 2 of 12)" */
function nbm_vehicle_alt( $post_id, $n = 0, $total = 0 ) {
    $cond   = nbm_f( 'condition', $post_id );
    $label  = nbm_vehicle_label( $post_id );
    $body   = strtolower( nbm_f( 'body_type', $post_id ) );
    $colour = strtolower( nbm_f( 'colour', $post_id ) );
    $alt    = trim( ( $cond ? ucfirst( strtolower( $cond ) ) . ' ' : '' ) . $label );
    if ( $body && false === stripos( $alt, $body ) ) { $alt .= ', ' . $body; }
    if ( $colour ) { $alt .= ', ' . $colour; }
    if ( $n && $total > 1 ) { $alt .= ' (photo ' . (int) $n . ' of ' . (int) $total . ')'; }
    return $alt;
}

/**
 * Van page address that says what the van is: used-man-tge-3-180-lion-xc-4x4-auto-
 * panel-van-for-sale-<stock>. The old addresses were the bare derivative, so 13 vans
 * shared one name and differed only by -2 ... -13.
 */
function nbm_vehicle_slug_from( $make, $model, $derivative, $condition, $body, $stock_id ) {
    $d = ' ' . strtolower( (string) $derivative ) . ' ';
    foreach ( array_filter( array( strtolower( (string) $make ), strtolower( (string) $model ) ) ) as $w ) {
        $d = str_replace( ' ' . $w . ' ', ' ', $d );
    }
    $d = preg_replace( '/\(s\/s\)|\bs\/s\b|\beuro\s*\d\b|\b\d+dr\b|\bbiturbo\b|\(\d+\s*ps\)|\b\d+\s*ps\b|\bdiesel\b|\bpetrol\b|\bmanual\b|\bfwd\b|\bstandard\b/', ' ', $d );
    $d = preg_replace( '/^\s*\d\.\d\s+/', ' ', $d );               // leading engine size "2.0"
    $d = preg_replace( '/\b(\d)(\d{3})d\b/', '$1 $2', $d );          // 3180d -> 3 180
    $d = preg_replace( '/\b(\d)\.(\d{3})\b/', '$1 $2', $d );         // 4.180 -> 4 180
    $d = preg_replace( '/\b(4wd|awd|4motion)\b/', '4x4', $d );
    $d = sanitize_title( trim( preg_replace( '/\s+/', ' ', $d ) ) );
    if ( strlen( $d ) > 60 ) { $d = substr( $d, 0, strrpos( substr( $d, 0, 60 ), '-' ) ?: 60 ); }

    $parts = array();
    $c = strtolower( (string) $condition );
    if ( in_array( $c, array( 'new', 'used' ), true ) ) { $parts[] = $c; }
    $parts[] = sanitize_title( $make );
    $parts[] = sanitize_title( $model );
    if ( $d ) { $parts[] = $d; }
    $b = sanitize_title( $body );
    if ( $b && false === strpos( '-' . $d . '-', '-' . $b . '-' ) ) { $parts[] = $b; }
    $parts[] = 'for-sale';
    $sid = substr( preg_replace( '/[^a-z0-9]/', '', strtolower( (string) $stock_id ) ), -6 );
    if ( $sid ) { $parts[] = $sid; }
    return sanitize_title( implode( '-', array_filter( $parts ) ) );
}

function nbm_vehicle_slug( $post_id ) {
    $stock = get_post_meta( $post_id, 'vehicle_id', true );
    if ( '' === (string) $stock ) { return ''; }
    return nbm_vehicle_slug_from(
        get_post_meta( $post_id, 'make', true ), get_post_meta( $post_id, 'model', true ),
        get_post_field( 'post_title', $post_id ), get_post_meta( $post_id, 'condition', true ),
        get_post_meta( $post_id, 'body_type', true ), $stock
    );
}

/**
 * One-off: give every live AutoTrader van its new address. WordPress records the
 * old one (_wp_old_slug) and redirects it. Vans without a stock id (Holdens-era
 * manual listings such as /vehicle/man-tge-camper/) keep their address.
 */
function nbm_vehicle_slugs_migrate() {
    $done = array( 'renamed' => 0, 'kept' => 0, 'skipped' => 0, 'examples' => array() );
    $ids  = get_posts( array( 'post_type' => 'vehicle', 'post_status' => 'publish', 'numberposts' => -1, 'fields' => 'ids' ) );
    foreach ( $ids as $id ) {
        $want = nbm_vehicle_slug( $id );
        if ( '' === $want ) { $done['skipped']++; continue; }
        $have = get_post_field( 'post_name', $id );
        if ( $have === $want || 0 === strpos( $have, $want ) ) { $done['kept']++; continue; }
        $r = wp_update_post( array( 'ID' => $id, 'post_name' => $want ), true );
        if ( is_wp_error( $r ) ) { $done['skipped']++; continue; }
        $done['renamed']++;
        if ( count( $done['examples'] ) < 5 ) { $done['examples'][] = $have . ' -> ' . get_post_field( 'post_name', $id ); }
    }
    return $done;
}
add_action( 'init', function () {
    if ( 'yes' === get_option( 'nbm_vehicle_slugs_v1' ) ) { return; }
    if ( ! add_option( 'nbm_vehicle_slugs_v1_lock', time(), '', 'no' ) ) { return; }
    $res = nbm_vehicle_slugs_migrate();
    update_option( 'nbm_vehicle_slugs_v1_result', $res + array( 'at' => current_time( 'mysql' ) ), false );
    update_option( 'nbm_vehicle_slugs_v1', 'yes', false );
    delete_option( 'nbm_vehicle_slugs_v1_lock' );
    nbm_purge_page_cache();
}, 30 );

/** Branch pages (linked from each Google Business Profile). */
function nbm_branch_pages() {
    return array(
        2651 => array( 'town' => 'Leeds', 'phone' => '0113 279 7901', 'tel' => '+441132797901', 'place' => 'Whitehall Industrial Estate, minutes from the M621',
            'address' => array( 'Whitehall Industrial Estate', 'Ashfield Way', 'Leeds', 'LS12 5JB' ) ),
        2654 => array( 'town' => 'Burnley', 'phone' => '01282 611 616', 'tel' => '+441282611616', 'place' => 'Lomeshaye Industrial Estate, Nelson, off junction 13 of the M65',
            'address' => array( 'Lomeshaye Industrial Estate', 'Kirby Road', 'Nelson', 'BB9 6RS' ) ),
        2653 => array( 'town' => 'Rochdale', 'phone' => '01706 868 668', 'tel' => '+441706868668', 'place' => 'Fishwick Street, Rochdale',
            'address' => array( 'The Old Railway Yard', 'Fishwick Street', 'Rochdale', 'OL16 5NA' ) ),
    );
}

// Titles and descriptions for the pages that carry the most search weight.
add_filter( 'wpseo_title', function ( $title ) {
    if ( is_front_page() ) {
        return nbm_front_title();
    }
    if ( is_post_type_archive( 'vehicle' ) ) {
        // 1.4.2: live count and lowest price, e.g. "MAN Vans for Sale | 43 in Stock from £26,495 + VAT".
        $s = function_exists( 'nbm_man_stock_summary' ) ? nbm_man_stock_summary() : array( 'count' => 0 );
        if ( ! empty( $s['count'] ) && ! empty( $s['from'] ) ) {
            return 'MAN Vans for Sale | ' . $s['count'] . ' in Stock from £' . number_format( $s['from'] ) . ( $s['vat'] ? ' + VAT' : '' ) . ' | Steadplan';
        }
        return 'MAN Vans for Sale | New & Used MAN TGE Stock | Steadplan';
    }
    $b = nbm_branch_pages();
    if ( is_page() && isset( $b[ get_queried_object_id() ] ) ) {
        $t = $b[ get_queried_object_id() ]['town'];
        // 1.4.2: lead with the town search ("vans for sale burnley", "used vans rochdale").
        return 'New & Used Vans for Sale in ' . $t . ' | MAN TGE Dealer | Steadplan';
    }
    return $title;
}, 40 );
add_filter( 'wpseo_metadesc', function ( $desc ) {
    if ( is_front_page() ) {
        return nbm_front_desc();
    }
    $b = nbm_branch_pages();
    if ( is_page() && isset( $b[ get_queried_object_id() ] ) ) {
        $x = $b[ get_queried_object_id() ];
        return 'Vans for sale at Steadplan ' . $x['town'] . ': new and used MAN TGE vans in stock now, plus leasing, servicing and conversions at ' . $x['place'] . '. Call ' . $x['phone'] . '.';
    }
    return $desc;
}, 40 );

/** Live stock cards, server-rendered so Google sees them. */
function nbm_stock_cards( $args = array() ) {
    $q = new WP_Query( array_merge( array(
        'post_type' => 'vehicle', 'post_status' => 'publish', 'posts_per_page' => 6,
        'orderby' => 'date', 'order' => 'DESC', 'no_found_rows' => true,
    ), $args ) );
    if ( ! $q->have_posts() ) { return ''; }
    $h = '<div class="nbm-stock-grid">';
    foreach ( $q->posts as $p ) {
        $h .= nbm_stock_card( $p->ID );
    }
    return $h . '</div>';
}

/** True when the site shows this price "+ VAT" (same rule as the showroom and van pages). */
function nbm_price_plus_vat( $id ) {
    return 'Van' === (string) nbm_f( 'vehicle_type', $id ) && 'Yes' !== (string) nbm_f( 'vat_excluded', $id );
}

/** One stock card, styled like the showroom: photo, name, condition and miles, price. */
function nbm_stock_card( $id ) {
    $photos = nbm_vehicle_photos( $id );
    $img    = $photos ? nbm_at_img( $photos[0], 'w600' ) : get_template_directory_uri() . '/images/thumb.jpg';
    $price  = preg_replace( '/[^0-9.]/', '', nbm_f( 'supplied_price', $id ) );
    $miles  = preg_replace( '/[^0-9]/', '', nbm_f( 'mileage', $id ) );
    $vat    = nbm_price_plus_vat( $id ) ? ' + VAT' : '';
    $cond   = ucfirst( strtolower( (string) nbm_f( 'condition', $id ) ) );
    $label  = function_exists( 'nbm_vehicle_short_label' ) ? nbm_vehicle_short_label( $id ) : nbm_vehicle_label( $id );
    $meta   = array_filter( array( $cond, '' !== $miles ? number_format( (int) $miles ) . ' miles' : '' ) );
    return '<a class="nbm-stock-card" href="' . esc_url( get_permalink( $id ) ) . '">'
        . '<img src="' . esc_url( $img ) . '" alt="' . esc_attr( nbm_vehicle_alt( $id ) ) . '" width="480" height="360" loading="lazy" decoding="async">'
        . '<span class="nbm-stock-title">' . esc_html( $label ) . '</span>'
        . ( $meta ? '<span class="nbm-stock-meta">' . esc_html( implode( ' · ', $meta ) ) . '</span>' : '' )
        . ( '' !== $price ? '<span class="nbm-stock-price">&pound;' . esc_html( number_format( (float) $price ) . $vat ) . '</span>' : '' )
        . '</a>';
}

function nbm_stock_css() {
    static $done = false;
    if ( $done ) { return ''; }
    $done = true;
    // Matches the showroom: #707070 cards with 22px corners, white Sora titles that turn
    // lime on hover, lime prices; the section sits on the site's own dark background.
    return '<style>'
        . '.nbm-stock{padding:80px 0;background:#2B2E34;color:#fff}.nbm-stock .wrapper{max-width:1320px;margin:0 auto;padding:0 40px}'
        . '@media(max-width:767px){.nbm-stock{padding:56px 0}.nbm-stock .wrapper{padding:0 20px}}'
        . '.nbm-stock h2{font-family:"Sora",sans-serif;font-weight:500;font-size:clamp(28px,3.2vw,44px);line-height:1.1;margin:0 0 12px;color:#fff}'
        . '.nbm-stock p.lead{font-size:18px;line-height:1.6;margin:0 0 34px;max-width:64ch;color:#c9cacd}'
        . '.nbm-stock p.lead a{color:#fff;text-decoration:underline;text-underline-offset:3px}'
        . '.nbm-stock-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:20px}'
        . '@media(max-width:1099px){.nbm-stock-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}'
        . '@media(max-width:599px){.nbm-stock-grid{grid-template-columns:minmax(0,1fr)}}'
        . '.nbm-stock-card{display:flex;flex-direction:column;background:#707070;border-radius:22px;padding:12px 12px 18px;color:#fff;text-decoration:none;transition:transform .3s ease}'
        . '.nbm-stock-card:hover{transform:translateY(-4px)}'
        . '.nbm-stock-card img{width:100%;height:auto;aspect-ratio:4/3;object-fit:cover;border-radius:16px;display:block}'
        . '.nbm-stock-title{font-family:"Sora",sans-serif;font-weight:500;font-size:17px;line-height:1.3;padding:16px 6px 6px;color:#fff;transition:color .3s ease}'
        . '.nbm-stock-card:hover .nbm-stock-title{color:#E3F74D}'
        . '.nbm-stock-meta{padding:0 6px;font-size:15px;color:#ececec}'
        . '.nbm-stock-price{margin-top:auto;padding:12px 6px 0;font-family:"Sora",sans-serif;font-weight:700;font-size:22px;color:#E3F74D}'
        . '.nbm-btn{display:inline-flex;align-items:center;gap:10px;font-family:"Sora",sans-serif;font-weight:500;font-size:15px;letter-spacing:.04em;text-transform:uppercase;padding:13px 22px;border-radius:10px;border:2px solid #E3F74D;color:#E3F74D;background:transparent;text-decoration:none;cursor:pointer;transition:background .25s,color .25s}'
        . '.nbm-btn:hover{background:#E3F74D;color:#1F2125}.nbm-btn svg{width:18px;height:18px;flex:none}'
        . '.nbm-btn-solid{background:#E3F74D;color:#1F2125}.nbm-btn-solid:hover{background:transparent;color:#E3F74D}'
        . '.nbm-btn-white{border-color:#fff;color:#fff}.nbm-btn-white:hover{background:#fff;color:#1F2125}'
        . '.nbm-stock .nbm-btn{margin-top:34px}'
        . '</style>';
}

/** Right-arrow icon used in NBM buttons. */
function nbm_arrow() {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
}

/** Branch pages: the vans in stock, straight after the opening section. */
function nbm_branch_stock_section() {
    $b = nbm_branch_pages();
    $id = get_queried_object_id();
    if ( ! is_page() || ! isset( $b[ $id ] ) ) { return; }
    $cards = nbm_stock_cards( array( 'posts_per_page' => 6 ) );
    if ( '' === $cards ) { return; }
    echo nbm_stock_css() . '<section class="nbm-stock"><div class="wrapper">'
        . '<h2>MAN TGE vans in stock at Steadplan ' . esc_html( $b[ $id ]['town'] ) . '.</h2>'
        . '<p class="lead">Our latest new and used vans, live from our stock list. Every van can be viewed and serviced at Steadplan ' . esc_html( $b[ $id ]['town'] ) . '. Call <a href="tel:' . esc_attr( $b[ $id ]['tel'] ) . '">' . esc_html( $b[ $id ]['phone'] ) . '</a> to arrange a viewing.</p>'
        . $cards . nbm_branch_stock_links( $id ) . '</div></section>';
}

// Photos in the sitemap, so Google Images knows about every van photo.
add_filter( 'wpseo_sitemap_urlimages', function ( $images, $post_id ) {
    if ( 'vehicle' !== get_post_type( $post_id ) ) { return $images; }
    $photos = nbm_vehicle_photos( $post_id );
    foreach ( array_slice( $photos, 0, 10 ) as $i => $u ) {
        $images[] = array( 'src' => nbm_at_img( $u, 'w800' ), 'title' => nbm_vehicle_alt( $post_id, $i + 1, count( $photos ) ), 'alt' => nbm_vehicle_alt( $post_id, $i + 1, count( $photos ) ) );
    }
    return $images;
}, 10, 2 );

// Van photos in the vehicle structured data (the theme has no featured images).
add_action( 'wp_head', function () {
    if ( ! is_singular( 'vehicle' ) ) { return; }
    $id = get_queried_object_id();
    $photos = array_map( function ( $u ) { return nbm_at_img( $u, 'w800' ); }, array_slice( nbm_vehicle_photos( $id ), 0, 6 ) );
    if ( ! $photos ) { return; }
    echo '<script type="application/ld+json">' . wp_json_encode( array(
        '@context' => 'https://schema.org', '@type' => 'Car', '@id' => get_permalink( $id ) . '#vehicle', 'image' => $photos,
    ), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE ) . '</script>' . "\n";
}, 31 );

/**
 * Enquiry and call counting that works without cookies: every phone tap, email tap
 * and sent enquiry form is sent to Fathom (cookieless) as an event, to Google
 * Analytics via the data layer when the visitor has accepted cookies, and to the
 * Meta Pixel as a Lead.
 */
add_action( 'wp_footer', function () {
    ?>
<script>
(function () {
  function send(name, kind) {
    try { if (window.fathom && fathom.trackEvent) fathom.trackEvent(name); } catch (e) {}
    try { (window.dataLayer = window.dataLayer || []).push({ event: 'nbm_lead', lead_type: kind, lead_label: name }); } catch (e) {}
    try { if (window.gtag) gtag('event', 'generate_lead', { lead_type: kind, lead_label: name }); } catch (e) {}
    try { if (window.fbq) fbq('track', 'Lead', { content_name: name }); } catch (e) {}
  }
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href^="tel:"],a[href^="mailto:"]') : null;
    if (!a) return;
    send(a.href.indexOf('tel:') === 0 ? 'Phone tap' : 'Email tap', a.href.indexOf('tel:') === 0 ? 'phone' : 'email');
  }, true);
  document.addEventListener('wpcf7mailsent', function () { send('Enquiry form sent', 'form'); }, false);
})();
</script>
    <?php
}, 99 );

// Server-side count of sent enquiry forms, by day, so the weekly report has a number
// that ad blockers and cookie refusals cannot hide.
add_action( 'wpcf7_mail_sent', function ( $form ) {
    $log = get_option( 'nbm_enquiry_log', array() );
    if ( ! is_array( $log ) ) { $log = array(); }
    $day = current_time( 'Y-m-d' );
    $title = is_object( $form ) && method_exists( $form, 'title' ) ? $form->title() : 'form';
    if ( ! isset( $log[ $day ] ) ) { $log[ $day ] = array(); }
    $log[ $day ][ $title ] = ( isset( $log[ $day ][ $title ] ) ? $log[ $day ][ $title ] : 0 ) + 1;
    $log = array_slice( $log, -400, null, true );
    update_option( 'nbm_enquiry_log', $log, false );
} );

// A plain summary for AI assistants (llms.txt), so ChatGPT, Gemini and others can
// describe Steadplan correctly.
add_action( 'template_redirect', function () {
    $path = isset( $_SERVER['REQUEST_URI'] ) ? strtok( (string) $_SERVER['REQUEST_URI'], '?' ) : '';
    if ( '/llms.txt' !== $path ) { return; }
    status_header( 200 );
    header( 'Content-Type: text/plain; charset=utf-8' );
    header( 'X-Robots-Tag: noindex' );
    // 1.4.0: fuller version. Every fact here is stated elsewhere on the site.
    $stock = (int) wp_count_posts( 'vehicle' )->publish;
    $lines = array(
        '# Steadplan',
        '',
        "> Steadplan is one of the UK's leading MAN TGE van dealers, selling new and used MAN TGE vans with finance, leasing, conversions, servicing and HGV repairs from three branches: Leeds, Burnley (Nelson) and Rochdale.",
        '',
        'Steadplan is a family business founded in 1983 and an authorised MAN dealership since 2001. '
            . ( $stock ? 'It has ' . $stock . ' vans in stock right now, listed' : 'Its stock is listed' )
            . ' with photos, prices and full specifications at ' . home_url( '/showroom/' ) . ' and updated daily.',
        '',
        '## Branches',
        '- Steadplan Leeds: Whitehall Industrial Estate, Ashfield Way, Leeds LS12 5JB. 0113 279 7901. Covers Leeds, Bradford, Wakefield, Harrogate, York and Huddersfield. ' . home_url( '/leeds/' ),
        '- Steadplan Burnley: Lomeshaye Industrial Estate, Kirby Road, Nelson BB9 6RS. 01282 611616. Covers Burnley, Nelson, Colne, Blackburn, Accrington, Clitheroe and Preston. ' . home_url( '/burnley/' ),
        '- Steadplan Rochdale: The Old Railway Yard, Fishwick Street, Rochdale OL16 5NA. 01706 868668. Covers Rochdale, Oldham, Bury, Bolton and Manchester. ' . home_url( '/rochdale/' ),
        '',
        '## Opening hours (all three branches)',
        '- Sales: Monday to Friday, 8:30am to 6pm. Closed at weekends.',
        '- Office: Monday to Friday, 8am to 6pm. Saturday, 8am to 12pm.',
        '- Workshop: opens at 6am six days a week, with late hours through the week.',
        '',
        '## What Steadplan offers',
        '- New MAN TGE vans: panel vans, crew vans and chassis cabs built up as tippers, dropsides and Lutons, including 4x4 versions.',
        "- Used vans: a changing stock of used commercial vehicles, each inspected and prepared in Steadplan's own workshop before sale.",
        "- Finance: through VW Financial Services, MotoNovo and Creditas, or the customer's own provider. Subject to status and income; applicants must be 18 or over.",
        '- Leasing: contract hire over 3 to 7 years for businesses of any size, with fixed monthly costs and servicing that can be built in.',
        '- Servicing and repairs: manufacturer-trained technicians for MAN and all makes of van, truck and trailer, more than 250,000 parts in stock and around-the-clock Mobile24 breakdown cover.',
        "- Conversions and upgrades: alloy wheels, light bars, roof racks, Edstr\u{00F6}m racking, custom seating and full custom conversions, fitted by Steadplan's own technicians so the van keeps its warranty.",
        '- Fleet sales: for businesses buying several vehicles.',
        '',
        '## Common questions',
        '- Is Steadplan an authorised MAN dealer? Yes, since 2001.',
        '- Does Steadplan sell used vans? Yes, alongside new MAN TGE vans, at all three branches.',
        '- Can Steadplan service vans and trucks that are not MAN? Yes, all makes of van, truck and trailer.',
        '- Can I buy a van on finance? Yes, subject to status and income.',
        '',
        '## Key pages',
        '- Vans for sale (live stock): ' . home_url( '/showroom/' ),
        '- MAN TGE for sale: ' . home_url( '/man-tge-for-sale/' ),
        '- Van leasing: ' . home_url( '/leasing/' ),
        '- Servicing and maintenance: ' . home_url( '/maintenance/' ),
        '- Conversions: ' . home_url( '/conversions/' ),
        '- Fleet sales: ' . home_url( '/fleet-sales/' ),
        '- Contact: ' . home_url( '/contact/' ),
    );
    echo implode( "\n", $lines ) . "\n";
    exit;
}, 1 );

// ═══ NBM 1.3.2: fixes from the 10 Dec site check ════════════════════════════

/** Vehicle filter taxonomies that act as landing pages. */
function nbm_vehicle_taxonomies() {
    return array( 'body_type', 'cab_type', 'fuel_type', 'colour', 'wheelbase_type' );
}

/** "Panel vans for sale", "Electric vans for sale", "White vans for sale". */
function nbm_term_heading( $term = null ) {
    $term = $term ? $term : get_queried_object();
    if ( ! $term || empty( $term->name ) ) { return 'Vans for sale'; }
    $name = trim( $term->name );
    if ( 'body_type' === $term->taxonomy ) {
        $plural = preg_match( '/(s|sh|ch|x)$/i', $name ) ? $name . 'es' : $name . 's';
        return ucfirst( strtolower( $plural ) ) . ' for sale';
    }
    if ( 'cab_type' === $term->taxonomy ) { return ucfirst( strtolower( $name ) ) . ' vans and trucks for sale'; }
    return ucfirst( strtolower( $name ) ) . ' vans for sale';
}

// Filter pages list every matching van on one page, like the showroom.
add_action( 'pre_get_posts', function ( $q ) {
    if ( is_admin() || ! $q->is_main_query() || ! $q->is_tax( nbm_vehicle_taxonomies() ) ) { return; }
    $q->set( 'post_type', 'vehicle' );
    $q->set( 'posts_per_page', 60 );
} );

add_filter( 'wpseo_title', function ( $title ) {
    if ( is_tax( nbm_vehicle_taxonomies() ) ) {
        $h = nbm_term_heading();
        return ucfirst( $h ) . ' | New & Used MAN TGE | Steadplan';
    }
    return $title;
}, 45 );
add_filter( 'wpseo_metadesc', function ( $desc ) {
    if ( is_tax( nbm_vehicle_taxonomies() ) ) {
        $t = get_queried_object();
        $n = isset( $t->count ) ? (int) $t->count : 0;
        return ( $n ? $n . ' ' : '' ) . strtolower( nbm_term_heading() ) . ' at Steadplan Leeds, Burnley and Rochdale, including new and used MAN TGE models. Photos, prices and full specs, updated daily.';
    }
    // Blog posts were all carrying the site's generic description.
    if ( is_singular( 'post' ) && ( '' === trim( (string) $desc ) || 0 === strpos( $desc, "We're a leading commercial vehicle dealership" ) || 0 === strpos( $desc, 'We&#039;re a leading' ) ) ) {
        $p    = get_queried_object();
        $text = has_excerpt( $p ) ? $p->post_excerpt : $p->post_content;
        $text = trim( preg_replace( '/\s+/', ' ', wp_strip_all_tags( strip_shortcodes( $text ) ) ) );
        if ( '' !== $text ) {
            if ( function_exists( 'mb_strlen' ) && mb_strlen( $text ) > 155 ) {
                $cut  = mb_substr( $text, 0, 152 );
                $sp   = mb_strrpos( $cut, ' ' );
                $text = rtrim( mb_substr( $cut, 0, $sp ? $sp : 152 ), " ,.;:-" ) . '...';
            }
            return $text;
        }
    }
    return $desc;
}, 45 );

// Old author archives (a Holdens developer) and stray tags stay out of Google; empty
// filter pages too.
add_filter( 'wpseo_robots', function ( $robots ) {
    if ( is_author() || is_tag() ) { return 'noindex, follow'; }
    if ( is_tax( nbm_vehicle_taxonomies() ) ) {
        $t = get_queried_object();
        if ( isset( $t->count ) && 0 === (int) $t->count ) { return 'noindex, follow'; }
    }
    return $robots;
}, 20 );
add_filter( 'wpseo_sitemap_exclude_author', function () { return array(); } );
add_filter( 'wpseo_sitemap_exclude_taxonomy', function ( $exclude, $taxonomy ) {
    return 'post_tag' === $taxonomy ? true : $exclude;
}, 11, 2 );

/** "New MAN TGE 3.180 BiTurbo LION XC Auto 4WD High Roof Panel Van, Indium Grey" */
function nbm_vehicle_short_label( $post_id, $with_colour = true ) {
    $d = ' ' . get_the_title( $post_id ) . ' ';
    $d = preg_replace( '/\s2\.0\s/', ' ', $d );
    $d = preg_replace( '/\b(\d)(\d{3})d\b/', '$1.$2', $d );
    $d = preg_replace( '/\(s\/s\)|\bEuro\s*6\b|\b\d+dr\b|\(\d+\s*ps\)|\bDiesel\b|\bStandard\b/i', ' ', $d );
    $d = trim( preg_replace( '/\s+/', ' ', $d ) );
    $make  = nbm_f( 'make', $post_id );
    $model = nbm_f( 'model', $post_id );
    // Some titles repeat the make and model ("MAN TGE Camper"); drop both before adding them back.
    if ( $make ) { $d = trim( preg_replace( '/^' . preg_quote( $make, '/' ) . '(\s+|$)/i', '', $d ) ); }
    if ( $model ) { $d = trim( preg_replace( '/^' . preg_quote( $model, '/' ) . '(\s+|$)/i', '', $d ) ); }
    $body = nbm_f( 'body_type', $post_id );
    $out  = trim( nbm_f( 'make', $post_id ) . ' ' . nbm_f( 'model', $post_id ) . ' ' . $d );
    if ( $body && false === stripos( $out, $body ) ) { $out .= ' ' . $body; }
    $colour = $with_colour ? nbm_f( 'colour', $post_id ) : '';
    if ( $colour ) { $out .= ', ' . ucwords( strtolower( $colour ) ); }
    return $out;
}

// Van titles: shorter, with colour, and a stock reference when vans are otherwise identical.
// NBM 1.5.0: van titles stay within 65 characters and no longer carry the stock reference (nbm_vehicle_title()).
add_filter( 'wpseo_title', function ( $title ) {
    return is_singular( 'vehicle' ) ? nbm_vehicle_title( get_queried_object_id() ) : $title;
}, 50 );

// Organisation details for Google's knowledge panel. Yoast already outputs the Organization;
// add the profiles the site footer links to (and the YouTube channel) plus a description.
add_filter( 'wpseo_schema_organization', function ( $data ) {
    $same = ( isset( $data['sameAs'] ) && is_array( $data['sameAs'] ) ) ? $data['sameAs'] : array();
    foreach ( array( 'https://www.instagram.com/steadplanltd/', 'https://www.tiktok.com/@steadplanltd', 'https://www.youtube.com/@steadplansales' ) as $u ) {
        if ( ! in_array( $u, $same, true ) ) { $same[] = $u; }
    }
    $data['sameAs'] = array_values( $same );
    if ( empty( $data['description'] ) ) {
        $data['description'] = "One of the UK's leading MAN TGE van dealers, with branches in Leeds, Burnley and Rochdale.";
    }
    // 1.4.0: from the About page ("established by the Smith family in 1983").
    if ( empty( $data['foundingDate'] ) ) {
        $data['foundingDate'] = '1983';
    }
    return $data;
} );

/** Homepage and promo videos live in uploads/nbm-video/ (moved there once), so theme updates stay small. */
function nbm_video_url( $file ) {
    $u = wp_upload_dir( null, false );
    return set_url_scheme( trailingslashit( $u['baseurl'] ) . 'nbm-video/' . $file );
}

// ═══ NBM 1.3.3: follow-ups from the 1.3.2 live check ═════════════════════════

// The showroom's styles hang off the archive's body class; the filter pages need it too.
add_filter( 'body_class', function ( $classes ) {
    if ( is_tax( nbm_vehicle_taxonomies() ) ) {
        $classes[] = 'post-type-archive';
        $classes[] = 'post-type-archive-vehicle';
    }
    return $classes;
} );

// The news page (blog index) still carried the site's generic description.
add_filter( 'wpseo_metadesc', function ( $desc ) {
    if ( is_home() && ! is_front_page() ) {
        return 'News, guides and offers from Steadplan, the MAN TGE van dealer with branches in Leeds, Burnley and Rochdale.';
    }
    return $desc;
}, 46 );

/**
 * Gives only the hero video this screen shows its file. With both videos set to load,
 * phones were also downloading the 10 MB desktop video. Must sit next to the videos.
 */
function nbm_hero_video_loader() {
    return '<script>(function(){var r=document.currentScript.parentNode,q=window.matchMedia("(min-width: 450px)");'
        . 'function go(){var v=r.querySelector(".vimeoVid."+(q.matches?"desktopVid":"mobileVid"));'
        . 'if(v&&!v.getAttribute("src")&&v.getAttribute("data-src")){v.src=v.getAttribute("data-src");v.muted=true;'
        . 'var p=v.play();if(p&&p.catch){p.catch(function(){});}}}'
        // NBM 1.5.0: start the video only once the page has finished loading; the poster shows until then.
        . 'function start(){go();if(q.addEventListener){q.addEventListener("change",go);}else if(q.addListener){q.addListener(go);}}'
        . 'if(document.readyState==="complete"){setTimeout(start,300);}else{window.addEventListener("load",function(){setTimeout(start,300);});}})();</script>';
}

// Blog posts: the post title is the page's H1, so headings typed as H1 inside a post
// body become H2 (one post had a second H1 on its call to action).
add_filter( 'the_content', function ( $content ) {
    if ( is_singular( 'post' ) && in_the_loop() && is_main_query() ) {
        $content = preg_replace( '#<h1(\s[^>]*)?>(.*?)</h1>#is', '<h2$1>$2</h2>', $content );
    }
    return $content;
}, 20 );

// ═══ NBM 1.4.0: AI search visibility (Dec 2026) ══════════════════════════════
// So ChatGPT, Gemini, Copilot, Perplexity and Google can read the branches, the stock
// and the common questions directly, and Bing hears about stock changes at once.

/** Map pins (from each branch page's own Google Maps link) and the areas each page lists. */
function nbm_branch_geo() {
    return array(
        2651 => array( 'lat' => 53.7789878, 'lng' => -1.614999,
            'areas' => array( 'Leeds', 'Bradford', 'Wakefield', 'Harrogate', 'York', 'Huddersfield', 'West Yorkshire', 'North Yorkshire' ) ),
        2654 => array( 'lat' => 53.8352127, 'lng' => -2.234205,
            'areas' => array( 'Burnley', 'Nelson', 'Colne', 'Blackburn', 'Accrington', 'Clitheroe', 'Preston', 'East Lancashire' ) ),
        2653 => array( 'lat' => 53.6118663, 'lng' => -2.1476759,
            'areas' => array( 'Rochdale', 'Oldham', 'Bury', 'Bolton', 'Manchester', 'Greater Manchester' ) ),
    );
}

/** One branch as an AutoDealer: the same @id everywhere it appears. Hours are the sales hours each branch page shows. */
function nbm_branch_dealer( $page_id ) {
    $b = nbm_branch_pages();
    $g = nbm_branch_geo();
    if ( ! isset( $b[ $page_id ], $g[ $page_id ] ) ) { return null; }
    $x   = $b[ $page_id ];
    $y   = $g[ $page_id ];
    $url = get_permalink( $page_id );
    $a   = $x['address'];
    return array(
        '@type'     => 'AutoDealer',
        '@id'       => $url . '#dealer',
        'name'      => 'Steadplan ' . $x['town'],
        'url'       => $url,
        'telephone' => $x['tel'],
        'image'     => home_url( '/wp-content/uploads/2023/09/logo-large.png' ),
        'brand'     => array( '@type' => 'Brand', 'name' => 'MAN' ),
        'parentOrganization' => array( '@id' => home_url( '/#organization' ) ),
        'address'   => array(
            '@type'           => 'PostalAddress',
            'streetAddress'   => $a[0] . ', ' . $a[1],
            'addressLocality' => $a[2],
            'postalCode'      => $a[3],
            'addressCountry'  => 'GB',
        ),
        'geo'       => array( '@type' => 'GeoCoordinates', 'latitude' => $y['lat'], 'longitude' => $y['lng'] ),
        'hasMap'    => 'https://www.google.com/maps?q=' . $y['lat'] . ',' . $y['lng'],
        'areaServed' => array_map( function ( $n ) { return array( '@type' => 'Place', 'name' => $n ); }, $y['areas'] ),
        'openingHoursSpecification' => array( array(
            '@type'     => 'OpeningHoursSpecification',
            'dayOfWeek' => array( 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday' ),
            'opens'     => '08:30',
            'closes'    => '18:00',
        ) ),
    );
}

/**
 * Questions added to each branch page's own question list. Every answer repeats what the
 * site already says (branch opening hours, the fleet sales finance providers, the About page).
 */
function nbm_branch_extra_faqs( $page_id ) {
    $b = nbm_branch_pages();
    if ( ! isset( $b[ $page_id ] ) ) { return array(); }
    $t = $b[ $page_id ]['town'];
    return array(
        array( 'What are the opening hours at Steadplan ' . $t . '?',
            '<p>Sales: Monday to Friday, 8:30am to 6pm, closed at weekends. Office: Monday to Friday, 8am to 6pm, and Saturday, 8am to 12pm. The workshop opens at 6am six days a week, with late hours through the week.</p>' ),
        array( 'Can I buy a van on finance?',
            '<p>Yes. Flexible finance is available through our trusted providers, VW Financial Services, MotoNovo and Creditas, or you can use your own. All finance is subject to status and income, and applicants must be 18 or over.</p>' ),
        array( 'Is Steadplan an authorised MAN dealer?',
            '<p>Yes. Steadplan has been an authorised MAN dealership since 2001, selling new MAN TGE vans and servicing MAN and all makes of van, truck and trailer. The family business was founded in 1983.</p>' ),
    );
}

/** Extra question boxes, in the accordion's own markup, for the first question list on a branch page. */
function nbm_accordion_extras() {
    static $done = false;
    if ( $done || ! is_page() ) { return ''; }
    $faqs = nbm_branch_extra_faqs( get_queried_object_id() );
    if ( ! $faqs ) { return ''; }
    $done = true;
    $icon = '<svg xmlns="http://www.w3.org/2000/svg" width="56" height="56" viewBox="0 0 56 56"><g transform="translate(-1725 -609)"><g transform="translate(1725 609)" fill="none" stroke="#f94638" stroke-width="2"><circle cx="28" cy="28" r="28" stroke="none"/><circle cx="28" cy="28" r="27" fill="none"/></g><g transform="translate(28.2 -0.301)"><g transform="translate(1716.801 629.301) rotate(45)"><line x2="23.889" transform="translate(0 0)" fill="none" stroke="#f94638" stroke-width="2"/></g><g transform="translate(1733.692 629.301) rotate(135)"><line x2="23.889" transform="translate(0 0)" fill="none" stroke="#f94638" stroke-width="2"/></g></g></g></svg>';
    $h = '';
    foreach ( $faqs as $f ) {
        $h .= '<div class="accordionWrapper"><h3 class="accordion"><div class="svg"></div><span>' . esc_html( $f[0] ) . '</span>' . $icon
            . '</h3><div class="panel"><div class="content">' . wp_kses_post( $f[1] ) . '</div></div></div>';
    }
    return $h;
}

/** Plain text for structured data: tags gone, spaces tidied. */
function nbm_schema_text( $html ) {
    $t = trim( preg_replace( '/\s+/', ' ', html_entity_decode( wp_strip_all_tags( (string) $html ), ENT_QUOTES, 'UTF-8' ) ) );
    return preg_replace( '/\s+([.,;:])/', '$1', $t );
}

// Branch pages: the branch as an AutoDealer, and its question list (the editable one plus
// the extras above) as an FAQPage, both matching what the page shows.
add_action( 'wp_head', function () {
    if ( ! is_page() ) { return; }
    $id = get_queried_object_id();
    $dealer = nbm_branch_dealer( $id );
    if ( ! $dealer ) { return; }
    $qa = array();
    $fc = function_exists( 'get_field' ) ? get_field( 'flexible_content', $id ) : null;
    if ( is_array( $fc ) ) {
        foreach ( $fc as $row ) {
            if ( empty( $row['acf_fc_layout'] ) || 'accordion' !== $row['acf_fc_layout'] || empty( $row['accordion_items'] ) || ! is_array( $row['accordion_items'] ) ) { continue; }
            foreach ( $row['accordion_items'] as $it ) {
                $q = nbm_schema_text( isset( $it['accordion_item_title'] ) ? $it['accordion_item_title'] : '' );
                $a = nbm_schema_text( isset( $it['accordion_item_description'] ) ? $it['accordion_item_description'] : '' );
                if ( '' !== $q && '' !== $a ) { $qa[] = array( $q, $a ); }
            }
        }
    }
    foreach ( nbm_branch_extra_faqs( $id ) as $f ) {
        $qa[] = array( $f[0], nbm_schema_text( $f[1] ) );
    }
    $graph = array( $dealer );
    if ( $qa ) {
        $graph[] = array(
            '@type' => 'FAQPage',
            '@id'   => get_permalink( $id ) . '#faq',
            'mainEntity' => array_map( function ( $f ) {
                return array( '@type' => 'Question', 'name' => $f[0], 'acceptedAnswer' => array( '@type' => 'Answer', 'text' => $f[1] ) );
            }, $qa ),
        );
    }
    echo '<script type="application/ld+json">' . wp_json_encode( array( '@context' => 'https://schema.org', '@graph' => $graph ), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE ) . '</script>' . "\n";
}, 32 );

/** schema.org condition for a van, from the feed's "NEW" / "USED". */
function nbm_schema_condition( $id ) {
    $c = strtolower( (string) nbm_f( 'condition', $id ) );
    if ( false !== strpos( $c, 'new' ) ) { return 'https://schema.org/NewCondition'; }
    if ( false !== strpos( $c, 'used' ) ) { return 'https://schema.org/UsedCondition'; }
    return '';
}

/** A van as a Car with its price, for stock lists. Same @id as the van's own page. */
function nbm_car_summary( $id ) {
    $url  = get_permalink( $id );
    $cond = ucfirst( strtolower( (string) nbm_f( 'condition', $id ) ) );
    $car  = array(
        '@type' => 'Car',
        '@id'   => $url . '#vehicle',
        'name'  => trim( ( 'New' === $cond || 'Used' === $cond ? $cond . ' ' : '' ) . nbm_vehicle_short_label( $id ) ),
        'url'   => $url,
    );
    $photos = nbm_vehicle_photos( $id );
    if ( $photos ) { $car['image'] = nbm_at_img( $photos[0], 'w800' ); }
    foreach ( array( 'make' => 'brand', 'model' => 'model', 'body_type' => 'bodyType' ) as $f => $p ) {
        $v = nbm_f( $f, $id );
        if ( '' !== $v ) { $car[ $p ] = $v; }
    }
    $sc = nbm_schema_condition( $id );
    if ( $sc ) { $car['itemCondition'] = $sc; }
    $miles = preg_replace( '/[^0-9]/', '', nbm_f( 'mileage', $id ) );
    if ( '' !== $miles ) {
        $car['mileageFromOdometer'] = array( '@type' => 'QuantitativeValue', 'value' => (int) $miles, 'unitCode' => 'SMI' );
    }
    $price = preg_replace( '/[^0-9.]/', '', nbm_f( 'supplied_price', $id ) );
    if ( '' !== $price ) {
        $car['offers'] = array(
            '@type' => 'Offer', 'price' => (float) $price, 'priceCurrency' => 'GBP',
            'availability' => 'https://schema.org/InStock', 'url' => $url,
            'priceSpecification' => array( '@type' => 'PriceSpecification', 'price' => (float) $price, 'priceCurrency' => 'GBP',
                'valueAddedTaxIncluded' => ! nbm_price_plus_vat( $id ) ),
        );
    }
    return $car;
}

// The showroom and the MAN TGE page: every van they list, with its price, as an ItemList.
add_action( 'wp_head', function () {
    $tge = is_page_template( 'template-man-tge.php' );
    if ( ! $tge && ! is_post_type_archive( 'vehicle' ) ) { return; }
    $args = array( 'post_type' => 'vehicle', 'post_status' => 'publish', 'posts_per_page' => 150,
        'orderby' => 'date', 'order' => 'DESC', 'no_found_rows' => true );
    if ( $tge ) {
        $args['meta_query'] = array( array( 'key' => 'model', 'value' => 'TGE', 'compare' => 'LIKE' ) );
    }
    $q = new WP_Query( $args );
    if ( ! $q->posts ) { return; }
    $items = array();
    foreach ( $q->posts as $i => $p ) {
        $items[] = array( '@type' => 'ListItem', 'position' => $i + 1, 'item' => nbm_car_summary( $p->ID ) );
    }
    echo '<script type="application/ld+json">' . wp_json_encode( array(
        '@context' => 'https://schema.org',
        '@type' => 'ItemList',
        'name' => $tge ? 'MAN TGE vans for sale at Steadplan' : 'Vans for sale at Steadplan',
        'numberOfItems' => count( $items ),
        'itemListElement' => $items,
    ), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE ) . '</script>' . "\n";
}, 32 );

// ── IndexNow: tells Bing (and the other IndexNow engines) the moment a van or page
// changes. Bing's index feeds ChatGPT search and Copilot. The key is public by design.
define( 'NBM_INDEXNOW_KEY', '38738c8c2aa2850cb4f81888b7507fc7' );
// SHA-256 of the token that reads the send log (POST nbm_ix_t). The token is not stored here.
define( 'NBM_INDEXNOW_STATUS_HASH', 'e97a76859a9ae1d46802542e7b04c747b88d1dd3db82ceed0ded32e660e0663e' );

add_action( 'template_redirect', function () {
    $path = isset( $_SERVER['REQUEST_URI'] ) ? strtok( (string) $_SERVER['REQUEST_URI'], '?' ) : '';
    if ( '/' . NBM_INDEXNOW_KEY . '.txt' === $path ) {
        status_header( 200 );
        header( 'Content-Type: text/plain; charset=utf-8' );
        header( 'X-Robots-Tag: noindex' );
        echo NBM_INDEXNOW_KEY;
        exit;
    }
    if ( 'POST' === ( isset( $_SERVER['REQUEST_METHOD'] ) ? $_SERVER['REQUEST_METHOD'] : '' ) && isset( $_POST['nbm_ix_t'] )
        && hash_equals( NBM_INDEXNOW_STATUS_HASH, hash( 'sha256', (string) wp_unslash( $_POST['nbm_ix_t'] ) ) ) ) {
        nocache_headers();
        header( 'Content-Type: application/json; charset=utf-8' );
        header( 'X-Robots-Tag: noindex' );
        $queue = get_option( 'nbm_indexnow_queue', array() );
        echo wp_json_encode( array(
            'seeded' => get_option( 'nbm_indexnow_seeded' ),
            'queued' => is_array( $queue ) ? count( $queue ) : 0,
            'next'   => wp_next_scheduled( 'nbm_indexnow_send' ),
            'log'    => get_option( 'nbm_indexnow_log', array() ),
        ), JSON_UNESCAPED_SLASHES );
        exit;
    }
}, 1 );

/** Adds addresses to the IndexNow queue. Urgent ones (new or removed pages) skip the daily limit. */
function nbm_indexnow_add( $urls, $urgent = false ) {
    $home = home_url( '/' );
    $q = get_option( 'nbm_indexnow_queue', array() );
    if ( ! is_array( $q ) ) { $q = array(); }
    $added = false;
    foreach ( (array) $urls as $u ) {
        $u = esc_url_raw( (string) $u );
        if ( '' === $u || 0 !== strpos( $u, $home ) || false !== strpos( $u, '__trashed' ) || false !== strpos( $u, '?' ) ) { continue; }
        $q[ $u ] = ( $urgent || ! empty( $q[ $u ] ) ) ? 1 : 0;
        $added = true;
    }
    if ( ! $added ) { return; }
    update_option( 'nbm_indexnow_queue', $q, false );
    if ( ! wp_next_scheduled( 'nbm_indexnow_send' ) ) {
        wp_schedule_single_event( time() + 60, 'nbm_indexnow_send' );
    }
}

/** True for content that belongs in search: published, no password, not set to noindex. */
function nbm_indexnow_wanted( $post ) {
    if ( ! $post || ! in_array( $post->post_type, array( 'vehicle', 'page', 'post' ), true ) ) { return false; }
    if ( '' !== $post->post_password ) { return false; }
    return '1' !== (string) get_post_meta( $post->ID, '_yoast_wpseo_meta-robots-noindex', true );
}

// New or edited content. The stock sync re-saves every van on every run, so for vans only a
// new listing counts here; real changes (price, mileage) are caught by the meta hook below.
add_action( 'transition_post_status', function ( $new, $old, $post ) {
    if ( 'publish' !== $new || wp_is_post_revision( $post ) || wp_is_post_autosave( $post ) || ! nbm_indexnow_wanted( $post ) ) { return; }
    $fresh = 'publish' !== $old;
    if ( 'vehicle' === $post->post_type && ! $fresh ) { return; }
    nbm_indexnow_add( array( get_permalink( $post ) ), $fresh );
    if ( 'vehicle' === $post->post_type ) {
        nbm_indexnow_add( array( home_url( '/showroom/' ), home_url( '/man-tge-for-sale/' ) ) );
    }
}, 20, 3 );

// A van's price or mileage changed (WordPress only fires this when the value really changes).
add_action( 'updated_post_meta', function ( $meta_id, $post_id, $key ) {
    if ( 'supplied_price' !== $key && 'mileage' !== $key ) { return; }
    $post = get_post( $post_id );
    if ( ! $post || 'vehicle' !== $post->post_type || 'publish' !== $post->post_status ) { return; }
    nbm_indexnow_add( array( get_permalink( $post ), home_url( '/showroom/' ), home_url( '/man-tge-for-sale/' ) ) );
}, 10, 3 );

// Sold or removed: the address is taken before WordPress renames it for the bin.
add_action( 'wp_trash_post', function ( $id ) {
    $post = get_post( $id );
    if ( $post && 'publish' === $post->post_status && nbm_indexnow_wanted( $post ) ) {
        nbm_indexnow_add( array( get_permalink( $post ) ), true );
        if ( 'vehicle' === $post->post_type ) {
            nbm_indexnow_add( array( home_url( '/showroom/' ), home_url( '/man-tge-for-sale/' ) ) );
        }
    }
} );

// One request per batch, at most once a day per address unless it is new or removed.
add_action( 'nbm_indexnow_send', 'nbm_indexnow_send' );
function nbm_indexnow_send() {
    $q = get_option( 'nbm_indexnow_queue', array() );
    delete_option( 'nbm_indexnow_queue' );
    if ( ! is_array( $q ) || ! $q ) { return; }
    $sent = get_option( 'nbm_indexnow_sent', array() );
    if ( ! is_array( $sent ) ) { $sent = array(); }
    $now  = time();
    $list = array();
    foreach ( $q as $u => $urgent ) {
        if ( ! $urgent && isset( $sent[ $u ] ) && $now - (int) $sent[ $u ] < DAY_IN_SECONDS ) { continue; }
        $list[] = $u;
    }
    if ( ! $list ) { return; }
    $list = array_slice( $list, 0, 10000 );
    $r = wp_remote_post( 'https://api.indexnow.org/indexnow', array(
        'timeout' => 20,
        'headers' => array( 'Content-Type' => 'application/json; charset=utf-8' ),
        'body'    => wp_json_encode( array(
            'host'        => wp_parse_url( home_url( '/' ), PHP_URL_HOST ),
            'key'         => NBM_INDEXNOW_KEY,
            'keyLocation' => home_url( '/' . NBM_INDEXNOW_KEY . '.txt' ),
            'urlList'     => $list,
        ), JSON_UNESCAPED_SLASHES ),
    ) );
    $code = is_wp_error( $r ) ? 'error: ' . $r->get_error_message() : (int) wp_remote_retrieve_response_code( $r );
    if ( 200 === $code || 202 === $code ) {
        foreach ( $list as $u ) { $sent[ $u ] = $now; }
        arsort( $sent );
        update_option( 'nbm_indexnow_sent', array_slice( $sent, 0, 3000, true ), false );
    } elseif ( ! is_int( $code ) || 429 === $code || $code >= 500 ) {
        // Network trouble or busy: try once more in an hour. Bad request or key errors are not retried.
        $retry = get_option( 'nbm_indexnow_queue', array() );
        if ( ! is_array( $retry ) ) { $retry = array(); }
        foreach ( $list as $u ) { $retry[ $u ] = 1; }
        update_option( 'nbm_indexnow_queue', $retry, false );
        if ( ! wp_next_scheduled( 'nbm_indexnow_send' ) ) {
            wp_schedule_single_event( $now + HOUR_IN_SECONDS, 'nbm_indexnow_send' );
        }
    }
    $log   = get_option( 'nbm_indexnow_log', array() );
    $log   = is_array( $log ) ? $log : array();
    $log[] = array( 'time' => gmdate( 'c', $now ), 'urls' => count( $list ), 'response' => $code, 'first' => array_slice( $list, 0, 3 ) );
    update_option( 'nbm_indexnow_log', array_slice( $log, -20 ), false );
}

// Once, after this version goes live: send every page, van and recent post Google can see.
add_action( 'init', function () {
    if ( '1' === get_option( 'nbm_indexnow_seeded' ) ) { return; }
    update_option( 'nbm_indexnow_seeded', '1', true );
    $urls = array( home_url( '/' ) );
    $ids  = array_merge(
        get_posts( array( 'post_type' => array( 'page', 'vehicle' ), 'post_status' => 'publish', 'numberposts' => 500, 'fields' => 'ids' ) ),
        get_posts( array( 'post_type' => 'post', 'post_status' => 'publish', 'numberposts' => 60, 'fields' => 'ids' ) )
    );
    foreach ( $ids as $pid ) {
        if ( nbm_indexnow_wanted( get_post( $pid ) ) ) { $urls[] = get_permalink( $pid ); }
    }
    nbm_indexnow_add( array_unique( $urls ), true );
}, 20 );

// ═══ NBM 1.4.1: readable van page headings ═══════════════════════════════════

/**
 * Van page heading: "New MAN TGE 3.180 BiTurbo LION XC Auto 4WD High Roof Panel Van".
 * The heading was AutoTrader's full derivative ("MAN TGE 2.0 3180d ... Euro 6 (s/s) 5dr").
 * Same wording as the van's title tag, without the colour; engine, fuel and wheelbase
 * stay in the spec list beside the photos.
 */
function nbm_vehicle_heading( $post_id ) {
    $cond = ucfirst( strtolower( nbm_f( 'condition', $post_id ) ) );
    return trim( ( 'New' === $cond || 'Used' === $cond ? $cond . ' ' : '' ) . nbm_vehicle_short_label( $post_id, false ) );
}

// ═══ NBM 1.4.2: showroom copy and questions, branch headings, van page trail ═══

/** "panel vans", "crew vans", "chassis cabs": a body type in the plural, for links and headings. */
function nbm_term_plural( $term ) {
    return strtolower( preg_replace( '/ for sale$/i', '', nbm_term_heading( $term ) ) );
}

/** Live MAN stock for the showroom title: how many vans, and the lowest price. */
function nbm_man_stock_summary() {
    static $s = null;
    if ( null !== $s ) { return $s; }
    $ids = get_posts( array( 'post_type' => 'vehicle', 'post_status' => 'publish', 'numberposts' => 300, 'fields' => 'ids',
        'meta_query' => array( array( 'key' => 'make', 'value' => 'MAN', 'compare' => '=' ) ) ) );
    $s = array( 'count' => count( $ids ), 'from' => 0, 'vat' => false );
    foreach ( $ids as $id ) {
        $p = (float) preg_replace( '/[^0-9.]/', '', (string) nbm_f( 'supplied_price', $id ) );
        if ( $p > 0 && ( ! $s['from'] || $p < $s['from'] ) ) { $s['from'] = $p; $s['vat'] = nbm_price_plus_vat( $id ); }
    }
    return $s;
}

/** Showroom questions. Every answer repeats what the site already says on other pages. */
function nbm_showroom_faqs() {
    $calls = array();
    foreach ( nbm_branch_pages() as $x ) { $calls[] = $x['town'] . ' ' . $x['phone']; }
    $last  = array_pop( $calls );
    return array(
        array( 'Are these vans new or used?', 'Both. This is every new and used van we have in stock, mostly MAN TGEs, and the list updates itself as vans arrive and sell. Each van\'s page shows whether it is new or used, its mileage and its price.' ),
        array( 'Can I buy a van on finance?', 'Yes. Flexible finance is available through our trusted providers, VW Financial Services, MotoNovo and Creditas, or you can use your own. All finance is subject to status and income, and applicants must be 18 or over.' ),
        array( 'How do I arrange a viewing?', 'Call your nearest branch: ' . implode( ', ', $calls ) . ' or ' . $last . '. Or send an enquiry from the van\'s page and we will get back to you.' ),
        array( 'Is Steadplan an authorised MAN dealer?', 'Yes. Steadplan has been an authorised MAN dealership since 2001, selling new MAN TGE vans and servicing MAN and all makes of van, truck and trailer. The family business was founded in 1983.' ),
        array( 'Can you service and convert the van for me?', 'Yes. All three branches service and repair MAN TGE vans and MAN trucks. We also fit everyday conversions such as wheel and tyre upgrades, bull bars, light bars and roof racks, and arrange specialist bodies such as tippers, dropsides and Lutons.' ),
        array( 'Do you lease vans as well?', 'Yes. We offer van leasing, including fleet deals when you need more than one van. Ask any branch for a quote.' ),
    );
}

function nbm_showroom_css() {
    static $done = false;
    if ( $done ) { return ''; }
    $done = true;
    return '<style>'
        . '.nbm-showroom-intro{font-size:17px;line-height:1.6;color:#c9cacd;margin:14px 0 0;max-width:64ch}'
        . '.nbm-showroom-intro a{color:#fff;text-decoration:underline;text-underline-offset:3px}'
        . '.nbm-type-links{display:flex;flex-wrap:wrap;gap:8px;margin:18px 0 28px;padding:0;list-style:none}'
        . '.nbm-type-links li{margin:0;padding:0}'
        . '.nbm-type-links a{display:inline-block;padding:7px 15px;border:1px solid rgba(255,255,255,.35);border-radius:999px;color:#fff;font-size:15px;line-height:1.3;text-decoration:none;transition:border-color .2s,color .2s}'
        . '.nbm-type-links a:hover{border-color:#E3F74D;color:#E3F74D}'
        . '@media(min-width:768px){.nbm-showroom-intro{font-size:18px;max-width:min(64ch,calc(70% - 30px))}.nbm-type-links{max-width:calc(70% - 30px)}}'
        . '.nbm-showroom-faq{padding:90px 0;background:#2B2E34;color:#fff}'
        . '@media(max-width:767px){.nbm-showroom-faq{padding:60px 0}}'
        . '.nbm-showroom-faq .nbm-kicker{display:block;font-family:"Sora",sans-serif;font-size:clamp(13px,1.1vw,15px);font-weight:600;letter-spacing:.1em;text-transform:uppercase;color:#E3F74D;margin:0 0 16px}'
        . '.nbm-showroom-faq h2{font-family:"Sora",sans-serif;font-weight:500;font-size:clamp(30px,3.4vw,48px);line-height:1.1;margin:0 0 14px;color:#fff}'
        . '.nbm-showroom-faq .intro{font-size:18px;line-height:1.6;color:#c9cacd;max-width:62ch;margin:0 0 28px}'
        . '.nbm-showroom-faq .nbm-links{display:flex;flex-wrap:wrap;gap:12px}'
        . '.nbm-showroom-faq .nbm-faq-grid{display:grid;grid-template-columns:minmax(0,.8fr) minmax(0,1.2fr);gap:60px;align-items:start}'
        . '@media(max-width:899px){.nbm-showroom-faq .nbm-faq-grid{grid-template-columns:minmax(0,1fr);gap:28px}}'
        . '.nbm-showroom-faq details{background:#1F2125;border-radius:16px;margin:0 0 12px;padding:0 24px}'
        . '.nbm-showroom-faq summary{list-style:none;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:20px;padding:20px 0;font-family:"Sora",sans-serif;font-size:18px;font-weight:500;color:#fff}'
        . '.nbm-showroom-faq summary::-webkit-details-marker{display:none}'
        . '.nbm-showroom-faq summary:after{content:"+";flex:none;font-size:28px;font-weight:300;line-height:1;color:#E3F74D;transition:transform .25s}'
        . '.nbm-showroom-faq details[open] summary:after{transform:rotate(45deg)}'
        . '.nbm-showroom-faq details p{font-size:16.5px;line-height:1.65;color:#c9cacd;margin:0;padding:0 0 22px}'
        . '</style>';
}

/** Under the showroom heading: what the list is, where, and a link to every body type in stock. */
function nbm_showroom_intro() {
    $towns = array();
    foreach ( nbm_branch_pages() as $pid => $x ) {
        $towns[] = '<a href="' . esc_url( get_permalink( $pid ) ) . '">' . esc_html( $x['town'] ) . '</a>';
    }
    $last = array_pop( $towns );
    $h = nbm_showroom_css() . '<p class="nbm-showroom-intro">Every new and used van we have in stock, straight from our live stock list: mostly MAN TGEs, for sale at Steadplan '
        . implode( ', ', $towns ) . ' and ' . $last . '. Finance, leasing, conversions and servicing from the same team.</p>';
    $links = array();
    $terms = get_terms( array( 'taxonomy' => 'body_type', 'hide_empty' => true ) );
    $terms = is_array( $terms ) ? $terms : array();
    // The main TGE bodies first, then anything else in stock (pickups, motorhomes).
    $rank  = array( 'panel-van' => 1, 'crew-van' => 2, 'chassis-cab' => 3 );
    usort( $terms, function ( $a, $b ) use ( $rank ) {
        $ra = isset( $rank[ $a->slug ] ) ? $rank[ $a->slug ] : 9;
        $rb = isset( $rank[ $b->slug ] ) ? $rank[ $b->slug ] : 9;
        return $ra === $rb ? strcmp( $a->name, $b->name ) : $ra - $rb;
    } );
    foreach ( $terms as $t ) {
        $u = get_term_link( $t );
        if ( ! is_wp_error( $u ) ) { $links[] = '<li><a href="' . esc_url( $u ) . '">' . esc_html( ucfirst( nbm_term_plural( $t ) ) ) . '</a></li>'; }
    }
    if ( get_page_by_path( 'man-tge-for-sale' ) ) {
        $links[] = '<li><a href="' . esc_url( home_url( '/man-tge-for-sale/' ) ) . '">MAN TGE buyer&#8217;s guide</a></li>';
    }
    return $h . ( $links ? '<ul class="nbm-type-links">' . implode( '', $links ) . '</ul>' : '' );
}

/** After the showroom list: questions (with FAQ markup) and the three branches. */
function nbm_showroom_faq_section() {
    $faqs = nbm_showroom_faqs();
    $btns = '';
    foreach ( nbm_branch_pages() as $pid => $x ) {
        $btns .= '<a class="nbm-btn nbm-btn-white" href="' . esc_url( get_permalink( $pid ) ) . '">Steadplan ' . esc_html( $x['town'] ) . nbm_arrow() . '</a>';
    }
    $h = nbm_stock_css() . nbm_showroom_css()
        . '<section class="nbm-showroom-faq"><div class="wrapper"><div class="nbm-faq-grid"><div>'
        . '<span class="nbm-kicker">Questions</span><h2>Buying a van from Steadplan.</h2>'
        . '<p class="intro">An authorised MAN dealer since 2001, with branches in Leeds, Burnley and Rochdale. Anything else, call your nearest branch.</p>'
        . '<div class="nbm-links">' . $btns . '</div></div><div>';
    foreach ( $faqs as $f ) {
        $h .= '<details><summary>' . esc_html( $f[0] ) . '</summary><p>' . esc_html( $f[1] ) . '</p></details>';
    }
    $h .= '</div></div></div></section>';
    $h .= '<script type="application/ld+json">' . wp_json_encode( array(
        '@context'   => 'https://schema.org',
        '@type'      => 'FAQPage',
        'mainEntity' => array_map( function ( $f ) {
            return array( '@type' => 'Question', 'name' => $f[0], 'acceptedAnswer' => array( '@type' => 'Answer', 'text' => $f[1] ) );
        }, $faqs ),
    ), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE ) . '</script>';
    return $h;
}

/**
 * The line above each branch page's main heading, so the heading says what people search:
 * "Vans for sale in Leeds", and "Burnley and Nelson" because the branch is in Nelson.
 */
function nbm_branch_kicker( $page_id ) {
    $b = nbm_branch_pages();
    if ( ! isset( $b[ $page_id ] ) ) { return ''; }
    $town = $b[ $page_id ]['town'];
    $site = isset( $b[ $page_id ]['address'][2] ) ? $b[ $page_id ]['address'][2] : $town;
    return 'Vans for sale in ' . $town . ( $site !== $town ? ' and ' . $site : '' );
}

/** Van page trail: Home, Showroom, then the van's body type ("Panel vans"). */
function nbm_vehicle_crumbs( $post_id ) {
    $c = array(
        array( 'text' => 'Home', 'url' => home_url( '/' ) ),
        array( 'text' => 'Showroom', 'url' => home_url( '/showroom/' ) ),
    );
    $t = wp_get_post_terms( $post_id, 'body_type' );
    if ( ! is_wp_error( $t ) && ! empty( $t ) ) {
        $u = get_term_link( $t[0] );
        if ( ! is_wp_error( $u ) ) { $c[] = array( 'text' => ucfirst( nbm_term_plural( $t[0] ) ), 'url' => $u ); }
    }
    return $c;
}

/** The visible trail above a van's heading (replaces the plain "Back to Showroom" link). */
function nbm_vehicle_crumbs_html( $post_id ) {
    $parts = array();
    foreach ( nbm_vehicle_crumbs( $post_id ) as $c ) {
        $parts[] = '<a href="' . esc_url( $c['url'] ) . '">' . esc_html( $c['text'] ) . '</a>';
    }
    return '<style>'
        . '.nbm-crumbs{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;margin:0 0 3rem;font-family:"Sora",sans-serif;font-weight:400;font-size:17px;line-height:1.4;color:#fff}'
        . '@media(min-width:1200px){.nbm-crumbs{font-size:19px}}@media(min-width:1400px){.nbm-crumbs{font-size:20px}}'
        . '.nbm-crumbs a{color:#fff;text-decoration:none;transition:color .2s}.nbm-crumbs a:hover{color:#6F49F6}'
        . '.nbm-crumbs .sep{color:#6F49F6}.nbm-crumbs svg{flex:none;height:18px;width:auto;margin-right:4px}'
        . '@media(min-width:1100px){.galleryArea .wrapper .nbm-crumbs{flex:1 0 100%}}'
        . '</style><nav class="nbm-crumbs" aria-label="Breadcrumb">'
        . '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 35.26 35.261" aria-hidden="true"><g transform="translate(1.5 1.061)"><g transform="translate(0 7.277)"><path d="M-38.209,0V25.423h25.422" transform="translate(38.209)" fill="none" stroke="#6f49f6" stroke-width="3"/></g><g transform="translate(0.332 0)"><path d="M-48.646-16.278l32.367-32.368" transform="translate(48.646 48.646)" fill="none" stroke="#6f49f6" stroke-width="3"/></g></g></svg>'
        . implode( '<span class="sep" aria-hidden="true">/</span>', $parts ) . '</nav>';
}

// The same trail in Google's breadcrumb data (was Home > Vehicles > raw AutoTrader name).
add_filter( 'wpseo_breadcrumb_links', function ( $crumbs ) {
    if ( ! is_singular( 'vehicle' ) ) { return $crumbs; }
    $id    = get_queried_object_id();
    $out   = nbm_vehicle_crumbs( $id );
    $out[] = array( 'text' => nbm_vehicle_heading_full( $id ), 'url' => get_permalink( $id ), 'id' => $id );
    return $out;
} );

/** Van pages: more vans of the same type, with links to that type's page and the MAN TGE page. */
function nbm_vehicle_more_section( $post_id ) {
    $is_tge = false !== stripos( (string) nbm_f( 'model', $post_id ), 'TGE' );
    $terms  = wp_get_post_terms( $post_id, 'body_type' );
    $term   = ( ! is_wp_error( $terms ) && ! empty( $terms ) ) ? $terms[0] : null;
    $args   = array( 'posts_per_page' => 4, 'post__not_in' => array( $post_id ) );
    if ( $is_tge ) { $args['meta_query'] = array( array( 'key' => 'model', 'value' => 'TGE', 'compare' => 'LIKE' ) ); }
    $make   = $is_tge ? 'MAN TGE ' : '';
    $cards  = '';
    $btns   = '';
    if ( $term ) {
        $cards = nbm_stock_cards( $args + array( 'tax_query' => array( array( 'taxonomy' => 'body_type', 'field' => 'term_id', 'terms' => (int) $term->term_id ) ) ) );
    }
    if ( '' !== $cards ) {
        $plural  = nbm_term_plural( $term );
        $heading = 'More ' . $make . $plural . ' for sale.';
        $u = get_term_link( $term );
        if ( ! is_wp_error( $u ) ) { $btns .= '<a class="nbm-btn" href="' . esc_url( $u ) . '">See all ' . esc_html( $plural ) . nbm_arrow() . '</a>'; }
    } else {
        $cards   = nbm_stock_cards( $args );
        $heading = 'More ' . ( $is_tge ? 'MAN TGE ' : '' ) . 'vans for sale.';
        $btns   .= '<a class="nbm-btn" href="' . esc_url( home_url( '/showroom/' ) ) . '">See all vans' . nbm_arrow() . '</a>';
    }
    if ( '' === $cards ) { return ''; }
    if ( $is_tge && get_page_by_path( 'man-tge-for-sale' ) ) {
        $btns .= '<a class="nbm-btn nbm-btn-white" href="' . esc_url( home_url( '/man-tge-for-sale/' ) ) . '">All MAN TGE vans' . nbm_arrow() . '</a>';
    }
    return nbm_stock_css() . '<style>'
        . '.nbm-more-vans{padding:80px 0;background:#2B2E34;color:#fff}@media(max-width:767px){.nbm-more-vans{padding:56px 0}}'
        . '.nbm-more-vans h2{font-family:"Sora",sans-serif;font-weight:500;font-size:clamp(28px,3.2vw,44px);line-height:1.1;margin:0 0 12px;color:#fff}'
        . '.nbm-more-vans p.lead{font-size:18px;line-height:1.6;margin:0 0 34px;max-width:64ch;color:#c9cacd}'
        . '.nbm-more-links{display:flex;flex-wrap:wrap;gap:12px;margin-top:34px}'
        . '</style><section class="nbm-more-vans"><div class="wrapper">'
        . '<h2>' . esc_html( $heading ) . '</h2>'
        . '<p class="lead">Similar new and used vans in stock now at Steadplan Leeds, Burnley and Rochdale.</p>'
        . $cards . '<div class="nbm-more-links">' . $btns . '</div></div></section>';
}

// ═══ NBM 1.5.0: step-one SEO fixes ═══════════════════════════════════════════

// 2. Sitemap and duplicates.
// colour-sitemap.xml was listed in the index but returned 404. /category/article/ is the only
// category and lists the same posts as /news/. The cab-type and fuel-type pages repeat the
// body-type pages and nothing links to them. None of these belong in the sitemap.
add_filter( 'wpseo_sitemap_exclude_taxonomy', function ( $exclude, $taxonomy ) {
    return in_array( $taxonomy, array( 'colour', 'category', 'cab_type', 'fuel_type' ), true ) ? true : $exclude;
}, 12, 2 );

/** Body-type pages with one van or none: out of the sitemap until there is more stock. */
add_filter( 'wpseo_exclude_from_sitemap_by_term_ids', function ( $ids ) {
    $terms = get_terms( array( 'taxonomy' => 'body_type', 'hide_empty' => false ) );
    foreach ( is_array( $terms ) ? $terms : array() as $t ) {
        if ( (int) $t->count <= 1 ) { $ids[] = (int) $t->term_id; }
    }
    return $ids;
} );

// Cab-type and fuel-type pages always, and any vehicle filter page showing one van or none
// (chassis cab, crew van, motorhome, pickup and the like), stay out of Google. Thin pages come
// back by themselves once they list two or more vans.
add_filter( 'wpseo_robots', function ( $robots ) {
    if ( is_tax( array( 'cab_type', 'fuel_type' ) ) ) { return 'noindex, follow'; }
    if ( is_tax( nbm_vehicle_taxonomies() ) ) {
        $t = get_queried_object();
        if ( isset( $t->count ) && (int) $t->count <= 1 ) { return 'noindex, follow'; }
    }
    return $robots;
}, 21 );

/** /category/article/ points Google at /news/, page for page. */
function nbm_news_url( $paged = 1 ) {
    $pid  = (int) get_option( 'page_for_posts' );
    $news = $pid ? get_permalink( $pid ) : home_url( '/news/' );
    return $paged > 1 ? trailingslashit( $news ) . 'page/' . (int) $paged . '/' : $news;
}
add_filter( 'wpseo_canonical', function ( $canonical ) {
    if ( is_category( 'article' ) ) { return nbm_news_url( max( 1, (int) get_query_var( 'paged' ) ) ); }
    return $canonical;
} );

// 4. Homepage structured data and share tags still had the 2023 title, description and date.
/** The homepage's title and description, used for the page, its structured data and share tags. */
function nbm_front_title() { return 'MAN TGE Vans for Sale in Leeds, Burnley & Rochdale | Steadplan'; }
function nbm_front_desc() { return "New and used MAN TGE vans for sale from one of the UK's leading MAN dealers, with branches in Leeds, Burnley and Rochdale. Leasing, conversions and servicing too."; }
// When the homepage's own content last changed (its heading and copy are set in the theme now).
if ( ! defined( 'NBM_HOME_MODIFIED' ) ) { define( 'NBM_HOME_MODIFIED', '2026-12-16T12:00:00+00:00' ); }
add_filter( 'wpseo_schema_webpage', function ( $data ) {
    if ( is_front_page() ) {
        $data['name']         = nbm_front_title();
        $data['description']  = nbm_front_desc();
        $data['dateModified'] = NBM_HOME_MODIFIED;
    }
    return $data;
} );
add_filter( 'wpseo_opengraph_title', function ( $t ) { return is_front_page() ? nbm_front_title() : $t; } );
add_filter( 'wpseo_opengraph_desc', function ( $d ) { return is_front_page() ? nbm_front_desc() : $d; } );
add_filter( 'wpseo_frontend_presentation', function ( $p ) {
    if ( is_front_page() && is_object( $p ) ) { $p->open_graph_article_modified_time = NBM_HOME_MODIFIED; }
    return $p;
} );

// 3/7. Hero headings: the keyword line is the H1 and the slogan keeps the old heading's look.
// The slogan sits in a div styled exactly as the old H1 computed (measured on the live site at
// every breakpoint, 16 Dec): homepage yellow and centred, other pages white.
function nbm_h1look_css() {
    static $done = false;
    if ( $done ) { return ''; }
    $done = true;
    $s = '.introduction .innerIntro .wrapper .titleWrapper .nbm-h1look';
    $h = '.home ' . $s;
    return '<style>'
        . $s . '{display:block;font-family:"Sora",sans-serif;font-weight:500;color:#fff;text-shadow:3px 2px 6px rgba(0,0,0,.35);margin:2rem 0;line-height:1.2;font-size:42px;max-width:none}'
        . $s . '.Yes{text-align:center}'
        . '@media(min-width:350px){' . $s . '{font-size:44px}}@media(min-width:370px){' . $s . '{font-size:46px}}'
        . '@media(min-width:768px){' . $s . '{font-size:80px}}@media(min-width:1100px){' . $s . '{font-size:90px}}'
        . '@media(min-width:1200px){' . $s . '{font-size:100px}}@media(min-width:1400px){' . $s . '{font-size:105px}}'
        . $h . '{font-size:44px;max-width:266px;color:#E3F74D;margin:0 auto;text-align:center;line-height:1}'
        . '@media(min-width:500px){' . $h . '{margin:2rem auto 0;line-height:1.2;max-width:100%}}'
        . '@media(min-width:768px){' . $h . '{font-size:60px}}@media(min-width:1100px){' . $h . '{font-size:65px}}'
        . '@media(min-width:1200px){' . $h . '{font-size:70px}}@media(min-width:1400px){' . $h . '{font-size:86px}}'
        . '.introduction .titleWrapper .nbm-h2-link{color:inherit;text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:5px}'
        . '</style>';
}

/** Leeds and Burnley: the H1 text above "Steadplan Leeds." (Rochdale keeps its 1.4.2 heading for now). */
function nbm_branch_h1( $page_id ) {
    $b = nbm_branch_pages();
    if ( ! isset( $b[ $page_id ] ) || 2653 === (int) $page_id ) { return ''; }
    $town = $b[ $page_id ]['town'];
    $site = isset( $b[ $page_id ]['address'][2] ) ? $b[ $page_id ]['address'][2] : $town;
    return 'Vans for Sale in ' . $town . ( $site !== $town ? ' and ' . $site : '' );
}

// 6. Branch stock sections: Leeds and Burnley also link to the MAN TGE and automatic vans pages.
function nbm_branch_stock_links( $page_id ) {
    $all = '<a class="nbm-btn" href="' . esc_url( home_url( '/showroom/' ) ) . '">See all vans for sale' . nbm_arrow() . '</a>';
    if ( 2653 === (int) $page_id ) { return $all; } // Rochdale unchanged
    $more = '';
    if ( get_page_by_path( 'man-tge-for-sale' ) ) {
        $more .= '<a class="nbm-btn nbm-btn-white" href="' . esc_url( home_url( '/man-tge-for-sale/' ) ) . '">MAN TGE vans for sale' . nbm_arrow() . '</a>';
    }
    if ( get_page_by_path( 'automatic-vans-for-sale' ) ) {
        $more .= '<a class="nbm-btn nbm-btn-white" href="' . esc_url( home_url( '/automatic-vans-for-sale/' ) ) . '">Automatic vans' . nbm_arrow() . '</a>';
    }
    if ( '' === $more ) { return $all; }
    return '<div style="display:flex;flex-wrap:wrap;gap:12px;margin-top:34px" class="nbm-branch-links">' . str_replace( 'class="nbm-btn', 'style="margin-top:0" class="nbm-btn', $all . $more ) . '</div>';
}

// 7. Blog thumbnails without a description use the post title.
function nbm_thumb_alt( $post_id ) {
    $alt = trim( (string) get_post_meta( (int) get_post_thumbnail_id( $post_id ), '_wp_attachment_image_alt', true ) );
    return '' !== $alt ? $alt : wp_strip_all_tags( get_the_title( $post_id ) );
}

// 7. Van pages: unique headings and titles of up to 65 characters.
/** "New MAN TGE ... Panel Van" plus the colour, the plate for used vans, and the stock number only when another van in stock would otherwise share the heading. */
function nbm_vehicle_heading_base( $post_id ) {
    $h      = nbm_vehicle_heading( $post_id );
    $colour = trim( (string) nbm_f( 'colour', $post_id ) );
    if ( '' !== $colour ) { $h .= ', ' . ucwords( strtolower( $colour ) ); }
    $plate = preg_replace( '/[^0-9]/', '', (string) nbm_f( 'plate', $post_id ) );
    if ( 'used' === strtolower( (string) nbm_f( 'condition', $post_id ) ) && '' !== $plate ) { $h .= ', ' . $plate . ' Plate'; }
    return $h;
}
function nbm_vehicle_heading_full( $post_id ) {
    static $counts = null;
    if ( null === $counts ) {
        $counts = array();
        foreach ( get_posts( array( 'post_type' => 'vehicle', 'post_status' => 'publish', 'numberposts' => 300, 'fields' => 'ids' ) ) as $v ) {
            $k = nbm_vehicle_heading_base( $v );
            $counts[ $k ] = isset( $counts[ $k ] ) ? $counts[ $k ] + 1 : 1;
        }
    }
    $h = nbm_vehicle_heading_base( $post_id );
    if ( isset( $counts[ $h ] ) && $counts[ $h ] > 1 ) {
        $ref = strtoupper( substr( preg_replace( '/[^a-z0-9]/i', '', (string) get_post_meta( $post_id, 'vehicle_id', true ) ), -6 ) );
        if ( '' !== $ref ) { $h .= ' (Stock No. ' . $ref . ')'; }
    }
    return $h;
}
/** Title tag: the fullest version that fits in 65 characters, without the stock reference. */
function nbm_vehicle_title( $post_id ) {
    $len    = function ( $t ) { return function_exists( 'mb_strlen' ) ? mb_strlen( $t ) : strlen( $t ); };
    $cond   = ucfirst( strtolower( (string) nbm_f( 'condition', $post_id ) ) );
    $pre    = ( 'New' === $cond || 'Used' === $cond ) ? $cond . ' ' : '';
    $label  = str_replace( ' 4WD', ' 4x4', nbm_vehicle_short_label( $post_id, false ) );
    $lite   = trim( preg_replace( '/\s+/', ' ', str_replace( ' BiTurbo', '', $label ) ) );
    $colour = trim( (string) nbm_f( 'colour', $post_id ) );
    $c      = '' !== $colour ? ', ' . ucwords( strtolower( $colour ) ) : '';
    foreach ( array( $pre . $label . $c . ' | Steadplan', $pre . $label . ' | Steadplan', $pre . $lite . $c . ' | Steadplan',
        $pre . $lite . ' | Steadplan', $pre . $lite . $c, $pre . $lite ) as $t ) {
        if ( $len( $t ) <= 65 ) { return $t; }
    }
    $t   = $pre . $lite;
    $cut = substr( $t, 0, 65 );
    return rtrim( substr( $cut, 0, (int) strrpos( $cut, ' ' ) ) );
}

// 5. Automatic vans page (/automatic-vans-for-sale/): created once, with its own template.
add_action( 'init', function () {
    if ( 'yes' === get_option( 'nbm_auto_page_v1' ) ) { return; }
    if ( ! add_option( 'nbm_auto_page_v1_lock', time(), '', 'no' ) ) { return; }
    if ( ! get_page_by_path( 'automatic-vans-for-sale' ) ) {
        wp_insert_post( array( 'post_type' => 'page', 'post_status' => 'publish', 'post_title' => 'Automatic Vans for Sale',
            'post_name' => 'automatic-vans-for-sale', 'post_content' => '', 'page_template' => 'template-automatic.php' ) );
    }
    update_option( 'nbm_auto_page_v1', 'yes', false );
    delete_option( 'nbm_auto_page_v1_lock' );
}, 32 );
/** Live automatic stock: how many vans, and how many vans in stock overall. */
function nbm_auto_stock() {
    static $s = null;
    if ( null !== $s ) { return $s; }
    $ids = get_posts( array( 'post_type' => 'vehicle', 'post_status' => 'publish', 'numberposts' => 300, 'fields' => 'ids',
        'meta_query' => array( array( 'key' => 'transmission', 'value' => 'Automatic' ) ) ) );
    $all = get_posts( array( 'post_type' => 'vehicle', 'post_status' => 'publish', 'numberposts' => 300, 'fields' => 'ids' ) );
    return $s = array( 'ids' => $ids, 'count' => count( $ids ), 'all' => count( $all ) );
}

// 7. Titles: blog posts over 60 characters (shortened by hand) and the automatic vans page.
add_filter( 'wpseo_title', function ( $title ) {
    if ( is_page( 'automatic-vans-for-sale' ) ) { return 'Automatic Vans for Sale | MAN TGE Automatic | Steadplan'; }
    if ( is_singular( 'post' ) ) {
        $short = array(
            2604 => 'The MAN TGE for Urban Deliveries in Manchester | Steadplan',
            2565 => 'Van Types by Industry: The Right Van for Your Trade',
            2547 => 'How Interest Rates Shape the Commercial Vehicle Industry',
            2509 => 'Why Regular Servicing Is Essential for Your MAN Van',
            2461 => 'Fleet Management for Small Businesses: Best Practices',
            2444 => "The Benefits of MAN's Eco-Friendly Commercial Vehicles",
            2359 => 'Van Buying Guide 2026: How to Choose the Right Van',
            2311 => 'Winter Van Maintenance Checklist: Keep Your Van on the Road',
            2264 => 'Van Conversion Services: Endless Possibilities | Steadplan',
            2232 => 'Apprenticeships and Long-Term Careers at Steadplan',
            2163 => 'The 2025 MAN TGE: Take Your Business to the Next Level',
        );
        $id = get_queried_object_id();
        if ( isset( $short[ $id ] ) ) { return $short[ $id ]; }
    }
    return $title;
}, 60 );

// 7. Meta descriptions: the policy pages, /category/article/ and the automatic vans page.
add_filter( 'wpseo_metadesc', function ( $desc ) {
    if ( is_page( 3 ) ) { return 'How Steadplan handles your personal information: when and why it is collected, how it is used and shared, and how it is kept secure.'; }
    if ( is_page( 1111 ) ) { return 'Which cookies steadplan.co.uk uses and what they do, including the strictly necessary cookies the site needs to work.'; }
    if ( is_page( 1402 ) ) { return "Steadplan's general terms and conditions for contracts to supply new MAN vehicles, which apply to orders placed with Steadplan Truck and Trailer Sales Ltd."; }
    if ( is_category( 'article' ) ) { return 'Every Steadplan article in one place: MAN TGE news, van buying guides, finance and leasing explainers, and servicing tips.'; }
    if ( is_page( 'automatic-vans-for-sale' ) ) {
        $a = nbm_auto_stock();
        return ( $a['count'] ? $a['count'] . ' automatic' : 'Automatic' ) . ' vans for sale at Steadplan, most of them new MAN TGEs. Photos, prices and full specs from our live stock list, with finance and leasing available.';
    }
    return $desc;
}, 60 );

// 6. Every blog post ends with a link to the matching sales page.
function nbm_post_sales_link( $post_id ) {
    $map = array(
        'tge'         => array( '/man-tge-for-sale/', 'MAN TGE vans for sale' ),
        'leasing'     => array( '/leasing/', 'Van leasing' ),
        'maintenance' => array( '/maintenance/', 'Van servicing and maintenance' ),
        'showroom'    => array( '/showroom/', 'New and used vans for sale' ),
        'conversions' => array( '/conversions/', 'Van conversions' ),
        'fleet'       => array( '/fleet-sales/', 'Fleet sales' ),
        'careers'     => array( '/careers/', 'Careers at Steadplan' ),
    );
    $by_id = array( 2604 => 'tge', 2163 => 'tge', 2368 => 'tge', 2444 => 'tge', 2509 => 'maintenance', 2608 => 'maintenance',
        2311 => 'maintenance', 2402 => 'leasing', 2346 => 'leasing', 2597 => 'leasing', 2547 => 'leasing', 2359 => 'showroom',
        2297 => 'showroom', 2565 => 'showroom', 2461 => 'fleet', 2264 => 'conversions', 2232 => 'careers', 869 => 'careers' );
    if ( isset( $by_id[ $post_id ] ) ) {
        $k = $by_id[ $post_id ];
    } else {
        $t = strtolower( get_the_title( $post_id ) );
        $k = false !== strpos( $t, 'tge' ) ? 'tge' : ( preg_match( '/financ|leas|interest/', $t ) ? 'leasing'
            : ( preg_match( '/servic|maintenance|breakdown|repair/', $t ) ? 'maintenance' : ( false !== strpos( $t, 'conversion' ) ? 'conversions'
            : ( false !== strpos( $t, 'fleet' ) ? 'fleet' : ( preg_match( '/apprentic|career/', $t ) ? 'careers' : 'showroom' ) ) ) ) );
    }
    return '<p class="nbm-related"><strong>Related:</strong> <a href="' . esc_url( home_url( $map[ $k ][0] ) ) . '">' . esc_html( $map[ $k ][1] ) . '</a></p>';
}
add_filter( 'the_content', function ( $content ) {
    if ( is_singular( 'post' ) && in_the_loop() && is_main_query() ) { $content .= nbm_post_sales_link( get_the_ID() ); }
    return $content;
}, 20 );

// 1.5.4: the MAN TGE blog posts also link to the MAN TGE page from their text, on the
// first plain mention of "MAN TGE" outside headings and existing links.
add_filter( 'the_content', function ( $content ) {
    if ( ! is_singular( 'post' ) || ! in_the_loop() || ! is_main_query() || ! in_array( get_the_ID(), array( 2163, 2604, 2368 ), true ) ) { return $content; }
    $skip  = 0;
    $parts = preg_split( '/(<[^>]+>)/', $content, -1, PREG_SPLIT_DELIM_CAPTURE );
    foreach ( $parts as $i => $part ) {
        if ( preg_match( '/^<(\/?)(a|h[1-6])\b/i', $part, $m ) ) { $skip += $m[1] ? -1 : 1; continue; }
        if ( $skip > 0 || '' === $part || '<' === $part[0] || ! preg_match( '/\bMAN TGE\b/', $part ) ) { continue; }
        $parts[ $i ] = preg_replace( '/\bMAN TGE\b/', '<a href="' . esc_url( home_url( '/man-tge-for-sale/' ) ) . '">MAN TGE</a>', $part, 1 );
        return implode( '', $parts );
    }
    return $content;
}, 19 );
